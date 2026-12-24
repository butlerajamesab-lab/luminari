/**
 * A made-up tenant, made-up landlord and made-up papers. The story goes in the
 * way the site stores it: as the declared-intake JSON, not as loose text.
 */
import { readFileSync, readdirSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { DECLARED_INTAKE_CONTEXT_MIME_TYPE } from '@shared/declared-intake-context';
import { CHECKED_STEP_LISTS } from '../../config/checked-step-lists';
import { build_declared_intake_context } from '../../declared-intake-context';
import { collectDerivedSemanticQualityIssues } from './derived-semantic-quality';
import { computeGovernedLegalRegistryHash, type GovernedLegalRegistryManifest } from './governed-legal-registry';
import { processLayer4 } from './layer-4-chronology_reconstruction';
import { processLayer6 } from './layer-6-entity_registry';
import { processLayer7 } from './layer-7-relationship_graph';
import { processLayer9 } from './layer-9-state_timeline';
import { processLayer12 } from './layer-12-rights_and_duties_matrix';
import { processLayer14 } from './layer-14-action_paths';
import { parseArtifact, type ParsedArtifact } from './parsing-substrate';
import { connectSourceWorkflows, type SourceWorkflowRow } from './source-workflow-registry';

const papers = path.join(__dirname, '__fixtures__/made-up-tenant');
const typed_story = readFileSync(path.join(papers, 'typed-story.txt'), 'utf8').trim().split('\n\n');
const checked_washington = CHECKED_STEP_LISTS.housing_violation!.find(record => record.state === 'WA')!;
const checked = new Map([[checked_washington.id!, {
  steps: checked_washington.steps, date_checked: checked_washington.date_checked,
  official_sources: checked_washington.official_sources, not_confirmed: checked_washington.not_verified ?? [],
}]]);

function parse_story(statements: string[]): Promise<ParsedArtifact> {
  const context = build_declared_intake_context({
    entry_surface: 'conversation_intake',
    selection_basis: 'deterministic_rules',
    selected_pipeline: 'housing',
    statements: statements.map((text, index) => ({ prompt_id: `conversation_statement_${index + 1}`, text })),
  });
  return parseArtifact('sha256:story', Buffer.from(JSON.stringify(context)), DECLARED_INTAKE_CONTEXT_MIME_TYPE);
}

function parse_papers(): Promise<ParsedArtifact[]> {
  return Promise.all(readdirSync(papers).filter(name => name.startsWith('sample-')).map(name =>
    parseArtifact(`sha256:${name}`, readFileSync(path.join(papers, name)), name.endsWith('.pdf') ? 'application/pdf' : 'text/plain', name)));
}

function washington_row(steps: unknown): SourceWorkflowRow {
  return {
    uuid: checked_washington.id!, workflow_type: 'housing_violation', jurisdiction: 'WA',
    verification_status: 'source_attached', registry_steps: steps, candidate_group_id: 'group', run_id: 'run',
    jurisdiction_code: 'WA', promoted_workflow_type: 'housing_violation', preferred_steps: steps,
    preferred_source_steps: steps, source_stage_row_ids: [1], source_logical_record_ids: ['logical-1'],
    source_files: ['source.docx'], record_fingerprint: 'fingerprint', disposition: 'inserted', bound_source_count: 1,
  };
}

function run(artifacts: ParsedArtifact[], stored_steps: unknown = checked_washington.steps, checked_lists = checked) {
  const entities = processLayer6({ artifacts }).data;
  const relationships = processLayer7({ entities, artifacts }).data;
  const transitions = processLayer9({ entities, artifacts }).data;
  const connected = connectSourceWorkflows([washington_row(stored_steps)], checked_lists);
  const governed_registry: GovernedLegalRegistryManifest = {
    contract_version: 'luminari.intake.governed-legal-registry.v2', source_tables: [],
    claims: [{ registry_id: 1, claim_type_id: 'eviction_unlawful', canonical_name: 'Eviction', description: null, jurisdiction_layer: null, domain: 'housing',
      governing_standards: [], required_evidence_types: [], allowed_evidence_types: [] }],
    elements: [], deadlines: [], workflows: connected.workflows, workflow_holds: connected.holds,
  };
  const governed_registry_hash = computeGovernedLegalRegistryHash(governed_registry);
  const candidates = processLayer12({
    entities, relationships, transitions, patterns: [], jurisdiction: 'WA', governed_registry, governed_registry_hash,
  }).data;
  const paths = processLayer14({
    candidates, governed_registry, governed_registry_hash,
  }).data;
  const name = (id: string) => entities.find(entity => entity.entity_id === id)?.canonical_name;
  return { entities, relationships, transitions, candidates, paths, name, holds: connected.holds };
}

describe("the made-up tenant's typed story", () => {
  it('reads the typed sentences, not the JSON around them, and keeps where each came from', async () => {
    const story = await parse_story(typed_story);
    expect(story.extracted_text).toBe(typed_story.join('\n'));
    for (const span of story.spans) {
      expect(story.extracted_text!.slice(span.start_offset, span.end_offset)).toBe(span.text);
      expect(span.source_kind).toBe('declared_statement');
    }
    expect(new Set(story.spans.map(span => span.source_record_index))).toEqual(new Set([0, 1, 2]));
  });

  it('finds one tenant, the landlord and the notice, and leads to the checked Washington steps', async () => {
    const result = run([await parse_story(typed_story)]);
    expect(result.entities.filter(entity => entity.type === 'person').map(entity => entity.canonical_name)).toEqual(['dana whitfield']);
    expect(result.entities.some(entity => entity.canonical_name === 'whitfield')).toBe(false);
    expect(result.relationships.map(item => [
      item.type, result.name(item.entity_a_id), item.role_a, result.name(item.entity_b_id), item.role_b,
    ])).toEqual([['landlord_tenant', 'dana whitfield', 'tenant', 'example harbor property management', 'landlord']]);
    expect(result.transitions.map(item => [result.name(item.entity_id), item.to_state])).toEqual([['dana whitfield', 'eviction_notice_served']]);
    expect(result.candidates.map(item => item.claim_type_id)).toEqual(['eviction_unlawful']);
    expect(result.paths.map(item => item.workflow_registry_id)).toEqual([checked_washington.id]);
  });

  it('still leads there with the notice, lease, pay stubs and texts added', async () => {
    const artifacts = [await parse_story(typed_story), ...await parse_papers()];
    const result = run(artifacts);
    expect(result.candidates.map(item => item.claim_type_id)).toEqual(['eviction_unlawful']);
    expect(result.paths.map(item => item.workflow_registry_id)).toEqual([checked_washington.id]);
    expect(collectDerivedSemanticQualityIssues({
      artifacts, chronology: processLayer4({ artifacts } as any).data, entities: result.entities,
      relationships: result.relationships, state_transitions: result.transitions,
    })).toEqual([]);
  });

  it('gives the checked steps in place of a wrong stored list, and names what is not confirmed', async () => {
    const old_steps = [{ ...(checked_washington.steps as any[])[0], deadline: 'SAME DAY' }, ...(checked_washington.steps as any[]).slice(1)];
    const result = run([await parse_story(typed_story)], old_steps);
    expect(result.holds).toEqual([]);
    const [action_path] = result.paths;
    expect(action_path.next_steps.map(step => step.action)).toEqual(checked_washington.steps.map(step => step.action_required));
    expect(JSON.stringify(action_path)).not.toContain('SAME DAY');
    expect(action_path.workflow_source_binding?.checked_steps).toEqual({
      date_checked: checked_washington.date_checked, official_sources: checked_washington.official_sources,
      not_confirmed: checked_washington.not_verified,
    });
    expect(action_path.foothold_complete).toBe(false);
  });

  it('holds a stored housing list that has no checked steps', async () => {
    const result = run([await parse_story(typed_story)], undefined, new Map());
    expect(result.holds).toMatchObject([{ reason: 'steps_not_checked' }]);
    expect(result.paths.every(item => item.workflow_registry_id === null)).toBe(true);
  });
});

describe('stories that are not an eviction', () => {
  it.each([
    'My name is Dana Whitfield. My landlord is Example Harbor Property Management. The heat has been out since November 20.',
    'My name is Dana Whitfield. My landlord is Example Harbor Property Management. I have not received an eviction notice.',
    'My name is Dana Whitfield. My landlord is Example Harbor Property Management. I am scared I will be evicted.',
    'My name is Dana Whitfield. My landlord is Example Harbor Property Management. He gave me 14 days to pay the late fee.',
    'My name is Dana Whitfield. My landlord is Example Harbor Property Management. They threatened to give me an eviction notice.',
    'My name is Dana Whitfield. My landlord is Example Harbor Property Management. He is threatening to have me evicted.',
    'My name is Dana Whitfield. My landlord is Example Harbor Property Management. If the landlord gives me an eviction notice I have nowhere to go.',
    'My name is Dana Whitfield. My landlord is Example Harbor Property Management. My sister was evicted last year.',
    'My name is Dana Whitfield. My landlord is Example Harbor Property Management. My sister said "I was evicted" last year.',
  ])('%s', async statement => {
    expect(run([await parse_story([statement])]).candidates).toEqual([]);
  });
});

describe('ways people write the same thing', () => {
  it.each([
    'I got a 3-day notice to pay rent or quit.',
    'They gave me thirty days to move out.',
    'I received an eviction notice yesterday.',
    'I will contest the eviction notice I received yesterday.',
    'If I ignore the eviction notice I got, what happens?',
    'I am worried because I got a 14-day notice to pay rent or move out.',
    'My sister and I were evicted.',
    'The paper says "you have 14 days to pay or move out" and it is addressed to me.',
  ])('%s', async sentence => {
    const story = await parse_story([`My name is Dana Whitfield. My landlord is Example Harbor Property Management. ${sentence}`]);
    expect(run([story]).candidates.map(item => item.claim_type_id)).toEqual(['eviction_unlawful']);
  });

  it('does not make the writer the landlord', async () => {
    const story = await parse_story(['My name is Dana Whitfield. I told my landlord, Example Harbor Property Management, about the heat.']);
    const result = run([story]);
    expect(result.relationships.length).toBeGreaterThan(0);
    for (const item of result.relationships) {
      expect(result.name(item.role_a === 'landlord' ? item.entity_a_id : item.entity_b_id)).toBe('example harbor property management');
    }
  });

  it('leaves the writer unnamed when the story gives two names', async () => {
    const result = run([await parse_story(['My name is Dana Whitfield.', 'My name is Robin Alder. I got a 14 day notice to move out.'])]);
    expect(result.transitions).toEqual([]);
  });
});

describe('a landlord or manager the story names some other way', () => {
  const live_story = [
    'My landlord gave me a 14-day notice to pay rent or move out. I live in Tacoma, Washington.',
    'This is a made-up test. The notice was taped to my door on December 15, 2026. My name is Dana Whitfield. The property manager is Martin Reyes and the company is Example Harbor Property Management.',
    'I have the notice and my lease. I want to stay in my home and find out who can help me.',
  ];

  it.each([['alone', false], ['with the papers', true]])('reads the manager and the company, and leads to the checked steps, %s', async (_label, with_papers) => {
    const result = run([await parse_story(live_story), ...(with_papers ? await parse_papers() : [])]);
    const found = result.entities.map(entity => `${entity.type}:${entity.canonical_name}`);
    expect(found).toContain('person:dana whitfield');
    expect(found).toContain('unknown:martin reyes');
    expect(found).toContain('organization:example harbor property management');
    expect(result.relationships.map(item => [
      item.type, result.name(item.entity_a_id), item.role_a, result.name(item.entity_b_id), item.role_b,
    ])).toEqual([['landlord_tenant', 'dana whitfield', 'tenant', 'landlord', 'landlord']]);
    expect(result.transitions.filter(item => result.name(item.entity_id) === 'landlord')).toEqual([]);
    expect(result.candidates.map(item => item.claim_type_id)).toEqual(['eviction_unlawful']);
    expect(result.paths.map(item => item.workflow_registry_id)).toEqual([checked_washington.id]);
  });

  it('does not make a company the landlord when the story never says so', async () => {
    const result = run([await parse_story(['My name is Dana Whitfield. The company is Example Harbor Foods and the manager is Martin Reyes. I was fired on December 1, 2026.'])]);
    expect(result.entities.some(entity => entity.canonical_name === 'example harbor foods')).toBe(true);
    expect(result.relationships).toEqual([]);
    expect(result.candidates).toEqual([]);
  });

  it.each([
    'My landlord was evicted last year.',
    'My landlord is getting evicted.',
    'My landlord is about to be evicted.',
    'My landlord told me he was evicted.',
    'My landlord lost the house and was evicted.',
    'I heard my landlord was evicted.',
    'My landlord got an eviction notice from the bank.',
    'My landlord has not given me an eviction notice.',
    'My landlord might have me evicted.',
    'My landlord will not fix the heat.',
    'My sister said "my landlord evicted me" last year.',
  ])('is not an eviction: %s', async sentence => {
    expect(run([await parse_story([`My name is Dana Whitfield. ${sentence}`])]).candidates).toEqual([]);
  });

  it.each([
    'My landlord evicted me.',
    'My landlord taped an eviction notice to my door.',
    'My landlord told me they are giving me 14 days to move out.',
    'I was evicted by my landlord.',
    'My landlord says I was evicted.',
    'I got an eviction notice from my landlord.',
  ])('is an eviction: %s', async sentence => {
    expect(run([await parse_story([`My name is Dana Whitfield. ${sentence}`])]).candidates.map(item => item.claim_type_id)).toEqual(['eviction_unlawful']);
  });

  it('keeps one landlord when a name is typed', async () => {
    const result = run([await parse_story(['My name is Dana Whitfield. My landlord is Example Harbor Property Management. My landlord gave me a 14-day notice to move out.'])]);
    expect(result.entities.some(entity => entity.canonical_name === 'landlord')).toBe(false);
    expect(result.candidates.map(item => item.claim_type_id)).toEqual(['eviction_unlawful']);
  });
});
