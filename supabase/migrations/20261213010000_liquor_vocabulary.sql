-- Users write "alcohol", "daaru" or "sharab"; the liquor/excise records (e.g. Bihar Prohibition and
-- Excise Act) use "liquor", so retrieval missed them. No jurisdiction hint: prohibition differs by state.
insert into public.legal_vocabulary(vocab_id,phrase,phrase_norm,language_tag,canonical_concept,expansion_terms,variants,candidate_domains,jurisdiction_hint,is_urgent)
values
  ('v-liquor-01','alcohol','alcohol','en','Liquor prohibition and excise offences',ARRAY['liquor','excise','intoxicant','prohibition','consumption','possession']::text[],ARRAY['liquor','booze','drinking party']::text[],ARRAY['police_criminal']::text[],NULL,false),
  ('v-liquor-02','daaru','daaru','roman_hi','Liquor prohibition and excise offences',ARRAY['liquor','excise','intoxicant','prohibition','consumption','possession']::text[],ARRAY['daru','sharab','sharaab','daaru party','sharab party']::text[],ARRAY['police_criminal']::text[],NULL,false),
  ('v-liquor-03','शराब','शराब','hi','Liquor prohibition and excise offences',ARRAY['liquor','excise','intoxicant','prohibition','consumption','possession']::text[],ARRAY['दारू','शराबबंदी','मद्य निषेध','मद्यनिषेध']::text[],ARRAY['police_criminal']::text[],NULL,false)
on conflict (vocab_id) do update set phrase=excluded.phrase, phrase_norm=excluded.phrase_norm, language_tag=excluded.language_tag,
  canonical_concept=excluded.canonical_concept, expansion_terms=excluded.expansion_terms, variants=excluded.variants,
  candidate_domains=excluded.candidate_domains, jurisdiction_hint=excluded.jurisdiction_hint, is_urgent=excluded.is_urgent;
