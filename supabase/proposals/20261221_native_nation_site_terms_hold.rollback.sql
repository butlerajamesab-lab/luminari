-- Undoes 20261221_native_nation_site_terms_hold.proposal.sql and its seed.
-- Removes only the hold list; no stored page or registry row is touched.
-- The capture worker reads this table before every site, so with the table
-- gone it reads no site at all until the table is back.
drop table if exists public.native_nation_site_terms_hold_v1;
