-- Already applied to production on 2026-12-21. The statements that ran there are
-- kept verbatim in
-- supabase/verification/applied/20261221121227_native_nation_site_terms_hold.sql.
-- The only difference is the registry join: a fresh replay has no registry rows,
-- so it builds the table and holds nothing instead of failing the foreign key.
create table if not exists public.native_nation_site_terms_hold_v1 (
  hold_id bigint generated always as identity primary key,
  nation_key text not null references public.native_nation_registry_v1 (nation_key),
  hold_class text not null check (
    hold_class in ('bars_scripted_access', 'bars_copying', 'terms_unread')
  ),
  terms_url text,
  terms_wording text,
  evidence_ref text not null,
  held_at timestamptz not null default now(),
  released_at timestamptz,
  release_note text,
  check ((released_at is null) = (release_note is null))
);

create unique index if not exists native_nation_site_terms_hold_v1_open_key
  on public.native_nation_site_terms_hold_v1 (nation_key)
  where released_at is null;

alter table public.native_nation_site_terms_hold_v1 enable row level security;
revoke all on public.native_nation_site_terms_hold_v1 from public, anon, authenticated, service_role;
insert into public.native_nation_site_terms_hold_v1
  (hold_class, nation_key, terms_url, terms_wording, evidence_ref)
select v.hold_class, v.nation_key, v.terms_url, v.terms_wording,
  coalesce(v.evidence_ref, 'project files lighthouse-site-capture/terms-pages-2026-12-21/terms-read-result.md (pages read 2026-12-21)')
from (values
  ('bars_scripted_access', 'bia:57ddeb41-4742-46ed-816e-ffabad9ce535', 'https://www.cowlitz.org/terms-use', 'through any automated means', 'project files tribal-cards/wa/cowlitz/HOLD-terms-of-use-2026-12-21.md (terms page read 2026-12-21)'),
  ('bars_scripted_access', 'bia:291141f8-9d81-4596-a1d3-41ec99a30171', 'https://enterpriserancheria.org/terms-of-use/', 'Copy, scrape, harvest, or collect content or data from the Website using automated means without our permission', null),
  ('bars_scripted_access', 'bia:00d0a4b5-5492-4fe4-998d-4c970d6624fc', 'https://www.mechoopda-nsn.gov/terms-of-use', 'You may use our Site for your noncommercial personal use and for no other purpose.', null),
  ('bars_scripted_access', 'bia:961f74a4-01fb-4c0d-b963-b877e4d71274', 'https://prairieisland.org/terms-and-conditions', 'using any automated means to monitor or copy the Service or its content', null),
  ('bars_scripted_access', 'bia:48b7aa69-d968-4d51-89b5-377594fca49c', 'https://www.semtribe.com/site-info/terms-and-conditions', 'Use any robot, spider, or other automatic device, process, or means to access the Sites for any purpose, including monitoring or copying any of the material on the Sites.', null),
  ('bars_scripted_access', 'bia:acfe0aa0-4096-4e3b-93af-4b8e5f389586', 'https://www.tolowa.gov/218/Terms-of-Service', 'Using any robot, spider or other similar automatic technology, process or means to access or use the Website for any purpose', null),
  ('bars_copying', 'bia:7e6058bb-dcac-422d-8186-25df12e85c36', 'https://www.bentonpaiutereservation.org/legal-notice.htm', 'for your personal use only and not for redistribution, unless consented to in writing by Benton Paiute Reservation', null),
  ('bars_copying', 'bia:6305b31f-ac4a-403e-be97-69c40c73e5f5', 'https://cahuilla-nsn.gov/terms', 'You may use the content on this website for personal, non-commercial purposes only.', null),
  ('bars_copying', 'bia:61c7aecb-ef8a-44d3-a917-295ef584e92d', 'https://chickasaw.net/cn/Terms.aspx', 'Unless otherwise specified, the Service is intended for your personal, noncommercial use only.', null),
  ('bars_copying', 'bia:4d942626-e416-45a8-aafb-a1f9c04a31ae', 'https://www.fcpotawatomi.com/copyright/', 'may not be reproduced, distributed, transmitted, displayed, published or broadcast without the prior written permission of FCPC', null),
  ('bars_copying', 'bia:dfcf5fe7-893d-4167-9661-364127cc9871', 'https://www.gilariver.org/index.php/misc/terms-of-use', 'may not be copied, used, reproduced, altered, distributed, or transmitted in whole or in part without the express written consent of Gila River Indian Community', null),
  ('bars_copying', 'bia:2ea97aea-b20c-4260-86aa-1aacab08d1d8', 'https://www.karuk.us/terms-conditions', 'You may view, download, or print materials from the site for personal, non-commercial use only.', null),
  ('bars_copying', 'bia:a1d43ec0-71b5-44a2-af7c-7b6de3dc00e2', 'https://klamathtribes.org/terms-and-condition/', 'for your own personal use subjected to restrictions set in these terms and conditions', null),
  ('bars_copying', 'bia:a5577e94-3a8d-4b97-894a-a551a6dcc3ce', 'https://mescaleroapachetribe.com/disclaimer-and-terms-of-use/', 'without the explicit written permission of the Mescalero Apache Tribe', null),
  ('bars_copying', 'bia:d3e51743-29a2-428f-b8ca-9a43a6828286', 'https://www.nisqually-nsn.gov/terms-use', 'Do not duplicate, publish, modify or otherwise distribute the material on the sites unless specifically authorized by the Nisqually Indian Tribe to do so.', null),
  ('bars_copying', 'bia:f89c793c-80b5-4689-bc27-e4f1730d7046', 'https://www.oneidaindiannation.org/terms-of-use', 'You may use this Site, and download or print Site content, only for your personal, non-commercial use.', null),
  ('bars_copying', 'bia:e0f23730-2925-4aea-bfc9-d8e8931aa5bf', 'https://www.osagenation-nsn.gov/terms-use', 'for personal, non-commercial transitory viewing only', null),
  ('bars_copying', 'bia:0c1d73fe-f216-43de-9da3-d2cf64c7f1d6', 'https://www.paumatribe.com/privacy-policy-and-terms-of-service/', 'may not be copied, modified, or distributed without our express consent', null),
  ('bars_copying', 'bia:f30b4c03-fe8a-4465-a7ee-d285167dd154', 'https://www.isletapueblo.com/', 'may not be reproduced or copied without the expressed written permission from the Pueblo of Isleta', 'public.native_nation_site_terms_survey_v1, survey run fdb4b066-e56c-46c5-ada5-c2640d6f0368 (wording on the stored page, capture_id 1699)'),
  ('bars_copying', 'bia:91176555-ce1f-47e4-a206-f8a4d09bc2cf', 'https://www.sanjuanpaiute-nsn.gov/pages/terms-of-use', 'may not be copied, used, reproduced, altered, distributed, or transmitted in whole or in part without the express written consent of San Juan Southern Paiute Tribe', null),
  ('bars_copying', 'bia:079f0948-2605-495d-b55d-639cc954661a', 'https://www.southernute-nsn.gov/terms-of-use', 'for personal, non-commercial transitory viewing only', null),
  ('bars_copying', 'bia:47bd72f5-9268-4b6d-9c8f-17deebac09e4', 'https://www.stillaguamish.com/terms-of-use/', 'No materials from this site may be copied, reproduced, modified, republished, uploaded, posted, transmitted, or distributed in any form or by any means without The Stillaguamish Tribe of Indians prior written permission.', null),
  ('terms_unread', 'bia:b7c88524-e41d-468e-8f97-c9227fb59bfb', 'https://www.ak-chin.nsn.us/index.php/misc/terms', null, null),
  ('terms_unread', 'bia:8f72bac1-c6d4-46d2-bad1-000cee428c18', 'https://www.ivanofbaytribe.org/terms', null, null),
  ('terms_unread', 'bia:3f8f4c9a-83f8-4bfb-a318-f215821b0d20', 'https://www.paiutetribelovelock.org/terms--condition.html', null, null),
  ('terms_unread', 'bia:573809f6-b3f8-46d8-86bd-bd2f2ac77b69', 'http://pitu.gov/terms/', null, null),
  ('terms_unread', 'bia:a9b56b5a-a37c-45d6-98f2-d010601c098d', 'http://pitu.gov/terms/', null, null),
  ('terms_unread', 'bia:403ec92c-5dae-480d-bfb5-8092f41550e8', 'http://pitu.gov/terms/', null, null),
  ('terms_unread', 'bia:91739812-ff08-40d9-9caf-54d8deb7154b', 'http://pitu.gov/terms/', null, null),
  ('terms_unread', 'bia:bc8547ed-a3e9-4d06-be13-a7f42fa74337', 'http://pitu.gov/terms/', null, null),
  ('terms_unread', 'bia:912b0c3a-04cf-4a0a-8104-2df9abe5ea74', 'http://pitu.gov/terms/', null, null),
  ('terms_unread', 'bia:00871b66-fd31-4598-9ca1-b8ced940f6ca', 'https://www.chehalistribe.org/legal-notices-terms-of-use/', null, null),
  ('terms_unread', 'bia:1d04e5b7-937d-4fd5-bbcc-61b0214979a0', 'https://chemehuevi.org/terms-and-conditions', null, null),
  ('terms_unread', 'bia:8b86a563-9c15-4d1b-84ea-0d60e5977dbe', 'https://www.hopi-nsn.gov/terms-of-service/', null, null),
  ('terms_unread', 'bia:4b55ed02-ab34-4e09-9df8-a7d1b80094b7', 'https://jamulindianvillage.com/terms/', null, null),
  ('terms_unread', 'bia:5240aae7-0ff1-4424-9738-b1382b5a0c3c', 'https://www.jemezpueblo.org/privacy', null, null),
  ('terms_unread', 'bia:7394c6a4-54fc-43fd-b8c1-0f30c381b886', 'http://www.tribalmuseum.jamestowntribe.org/hsg/copyright.php', null, null),
  ('terms_unread', 'bia:5218d6b9-1b93-44cf-a34d-4d1da4afacff', 'https://northernarapaho.com/', null, null)
) as v (hold_class, nation_key, terms_url, terms_wording, evidence_ref)
join public.native_nation_registry_v1 registry on registry.nation_key = v.nation_key
where not exists (
  select 1 from public.native_nation_site_terms_hold_v1 h
  where h.nation_key = v.nation_key and h.released_at is null
);
