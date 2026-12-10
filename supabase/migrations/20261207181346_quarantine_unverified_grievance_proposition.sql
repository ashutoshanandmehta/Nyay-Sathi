-- Preserve the audit history, but remove this legacy paraphrase from authority.
-- Its assigned PDF is the Consumer Protection Act, not the E-Commerce Rules.
-- The original Rules pages are separately ingested and remain available.
update public.legal_knowledge set review_status='retired',is_active=false,
 structured_data=coalesce(structured_data,'{}'::jsonb)||jsonb_build_object('quarantine_reason','Wrong source binding and unverified escalation interpretation; use original E-Commerce Rules pages instead.','quarantined_on','2026-12-07')
where record_id='pres-prop-prop-consumer-ecommerce-grievance-r4';
delete from public.public_retrieval_cache where record_ids @> array['pres-prop-prop-consumer-ecommerce-grievance-r4']::text[];
