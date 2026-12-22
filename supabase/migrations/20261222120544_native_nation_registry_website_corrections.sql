-- Lighthouse database (wepxlinwbjrkqdzkqpar).
-- Corrects 11 website addresses in the Native Nations registry. The BIA
-- Tribal Leaders Directory (pulled 2026-10-28) lists a third party's page for
-- these nations: ten caltribalfamilies.org directory pages and one South
-- Dakota state page. Five get the nation's own site; six are left blank,
-- because no working site of their own was found on 2026-12-22.
-- The old address and the evidence are kept in registry_source_ref. Stored
-- pages and tribal_leaders (BIA's own record) are not changed. A row is
-- changed only while it still holds the address BIA listed, so running this
-- again changes nothing.
update public.native_nation_registry_v1 registry
   set website_url = corrected.website_url,
       registry_source_ref = registry.registry_source_ref
         || '; website corrected 2026-12-22, BIA listed ' || corrected.listed_url
         || '; ' || corrected.evidence
  from (values
    ('bia:ee397a0e-0729-42db-8f4e-482404118a2f', 'https://sdtribalrelations.sd.gov/', 'https://hunkpatioyate.org/', 'site lists the tribal headquarters at Fort Thompson; National Indian Law Library lists it as the contact site'),
    ('bia:97b07b61-9d2e-4814-abdc-a1b0a1f1ec99', 'https://caltribalfamilies.org/places/cahto-tribe-of-the-laytonville-rancheria/', 'https://cahtotribe-nsn.gov/', 'site header and copyright line name the Tribe; federal .gov registry lists it to the Cahto Tribe'),
    ('bia:38db60ad-12ae-4e33-8eed-b11b66cf1bd8', 'https://caltribalfamilies.org/places/cold-springs-rancheria-of-mono-indians/', 'https://coldspringsrancheria.gov/', 'site title names the Rancheria; federal .gov registry lists it to Cold Springs Rancheria'),
    ('bia:00a74199-fcce-405e-ba92-48f28ca1ced8', 'https://caltribalfamilies.org/places/fort-bidwell-indian-community/', 'https://gidutikadpaiute.com/', 'site carries the Fort Bidwell Indian Community Council notices; National Indian Law Library lists it as the contact site'),
    ('bia:cb7ef34b-4b5e-4a13-9adc-509797c931e5', 'https://caltribalfamilies.org/places/table-mountain-rancheria/', 'https://tablemountainrancheria.com/', 'site header names the Rancheria and carries its Tribal Council page'),
    ('bia:75a42393-a1b7-46e9-8a42-d24b46c8719c', 'https://caltribalfamilies.org/places/cabazon-band-of-mission-indians/', null::text, 'cabazonindians-nsn.gov is registered to the Band in the federal .gov registry, but no page answered'),
    ('bia:78944a0a-9b2b-4d26-b312-7a05839ea367', 'https://caltribalfamilies.org/places/guidiville-rancheria/', null::text, 'guidiville.gov and guidiville-nsn.gov are registered to the Rancheria in the federal .gov registry, but no page answered'),
    ('bia:e1c5b4da-3f61-4c92-aeb4-718f6e93a36a', 'https://caltribalfamilies.org/places/manzanita-band-of-diegueno-mission-indians/', null::text, 'manzanita-nsn.gov is registered to the Band in the federal .gov registry, but shows only an empty starter page'),
    ('bia:ba24682f-679b-4658-b250-b2715fb0ce94', 'https://caltribalfamilies.org/places/alturas-indian-rancheria/', null::text, 'no site of its own found'),
    ('bia:bd76e670-69e9-4835-ad9b-269b16b1cdff', 'https://caltribalfamilies.org/places/big-lagoon-rancheria/', null::text, 'no site of its own found'),
    ('bia:420767c4-faca-4e61-bdad-7d3080abb1ff', 'https://caltribalfamilies.org/places/grindstone-indian-rancheria/', null::text, 'no site of its own found')
  ) as corrected (nation_key, listed_url, website_url, evidence)
 where registry.nation_key = corrected.nation_key
   and registry.website_url = corrected.listed_url;
