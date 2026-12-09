-- Removing a sample engagement after someone has practised on it (owner decision 2026-12-08, "go as per recommendation": yes, samples only).
--
-- What it adds: one function, discard_sample_engagement(engagement, typed client name). No table, column, grant on a table or trigger changes.
-- Safe for db:setup-hosted on the live database: nothing existing is changed, and the old code never calls the function.
--
-- It works only on an engagement of a client that carries the sample flag (clients.sample_added_at, migration 0047). For any other client it refuses with
-- "Only the sample can be removed this way.", so a real client can never reach it. The application routes by the same flag; this check is the database's own guard.
-- On a flagged sample it does what discard_engagement does, except that the checks for signed-off, approved and performed work do not apply, and the
-- practice records are removed with the engagement: lead sheet sign-offs, risk approvals, independence confirmations and conclusions, the audit opinion
-- and signed prior-year figures. The acceptance, planning and quality-review sign-offs live on the engagement row and go with it.
--
-- STORED FILES ARE STILL REFUSED (working papers, files on client requests and confirmations, uploads that have not finished): removing them would
-- need the file store cleaned after the commit, which only the retention deletion does. The sample comes with no files.
--
-- discard_engagement (0046), purge_engagement, retention_counts and engagements_archive_guard are unchanged. A locked or archived file is still refused here.
-- It never removes a client and never touches audit_log.
--
-- With a null name it only CHECKS: it returns {"blocker": the reason it would refuse, or null} and changes nothing, so the page and the removal give
-- the same reasons from one place. The role is not known to the database (only the firm is), so the application refuses anyone below partner.
create function discard_sample_engagement(p_engagement uuid, p_confirmed_name text) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_firm uuid := current_firm_id();
  v_eng engagements%rowtype;
  v_client text;
  v_sample boolean;
  v_later engagements%rowtype;
  v_blocker text;
  v_files text;
  v_counts jsonb := '{}'::jsonb;
  v_accept boolean;
  v_plan boolean;
  v_eq boolean;
  n bigint;
begin
  if v_firm is null then raise exception 'No firm is set for this transaction.'; end if;
  if p_confirmed_name is null then
    select * into v_eng from engagements where id = p_engagement and firm_id = v_firm;
  else
    select * into v_eng from engagements where id = p_engagement and firm_id = v_firm for update;
  end if;
  if v_eng.id is null then raise exception 'Engagement not found.'; end if;

  if p_confirmed_name is not null then
    perform 1 from audit_procedures where engagement_id = p_engagement and firm_id = v_firm for update;
    perform 1 from test_schedules where engagement_id = p_engagement and firm_id = v_firm for update;
    perform 1 from confirmations where engagement_id = p_engagement and firm_id = v_firm for update;
    perform 1 from journal_tests where engagement_id = p_engagement and firm_id = v_firm for update;
  end if;

  select name, sample_added_at is not null into v_client, v_sample from clients where id = v_eng.client_id and firm_id = v_firm;
  select * into v_later from engagements where prior_engagement_id = p_engagement and firm_id = v_firm order by period_start limit 1;
  v_files := case
    when exists (select 1 from working_papers where engagement_id = p_engagement and firm_id = v_firm) then 'a working paper'
    when exists (select 1 from client_request_files where engagement_id = p_engagement and firm_id = v_firm) then 'a file on a client request'
    when exists (select 1 from confirmation_files where engagement_id = p_engagement and firm_id = v_firm) then 'a file on a confirmation'
    when exists (select 1 from pending_uploads where engagement_id = p_engagement and firm_id = v_firm) then 'an upload that has not finished'
  end;
  v_blocker := case
    when v_sample is not true then 'Only the sample can be removed this way.'
    when v_eng.status <> 'open' or v_eng.archived_at is not null then 'Only an open engagement can be removed. Locked and archived files follow the retention rules.'
    when p_confirmed_name is not null and p_confirmed_name is distinct from v_client then 'The name typed does not match the client''s name.'
    when v_later.id is not null then 'Remove the engagement for ' || to_char(v_later.period_start, 'YYYY-MM-DD') || ' to ' || to_char(v_later.period_end, 'YYYY-MM-DD') || ' first: it was rolled forward from this one.'
    when v_files is not null then 'This engagement cannot be removed: it holds ' || v_files || '. Remove the files first.'
  end;
  if p_confirmed_name is null then return jsonb_build_object('blocker', v_blocker); end if;
  if v_blocker is not null then raise exception '%', v_blocker; end if;

  v_accept := v_eng.acceptance_approved_by is not null;
  v_plan := v_eng.planning_approved_by is not null;
  v_eq := v_eng.eq_signed_by is not null;

  -- Children first, as discard_engagement does, then the practice sign-off and approval tables. No table is referenced by another here, so the order among them is free.
  delete from test_schedule_lines where firm_id = v_firm and schedule_id in (select id from test_schedules where engagement_id = p_engagement and firm_id = v_firm); get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('test_schedule_lines', n);
  delete from test_schedules where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('test_schedules', n);
  delete from journal_lines where firm_id = v_firm and journal_entry_id in (select id from journal_entries where engagement_id = p_engagement and firm_id = v_firm); get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('journal_lines', n);
  delete from journal_entries where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('journal_entries', n);
  delete from journal_tests where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('journal_tests', n);
  delete from ledger_lines where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('ledger_lines', n);
  delete from ledger_entries where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('ledger_entries', n);
  delete from ledger_imports where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('ledger_imports', n);
  delete from mappings where firm_id = v_firm and account_id in (select id from accounts where engagement_id = p_engagement and firm_id = v_firm); get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('mappings', n);
  delete from accounts where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('accounts', n);
  delete from tb_imports where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('tb_imports', n);
  delete from client_requests where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('client_requests', n);
  delete from confirmations where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('confirmations', n);
  delete from audit_procedures where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('audit_procedures', n);
  delete from analytical_explanations where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('analytical_explanations', n);
  delete from materiality where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('materiality', n);
  delete from misstatements where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('misstatements', n);
  delete from note_texts where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('note_texts', n);
  delete from planning_answers where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('planning_answers', n);
  delete from review_point_replies where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('review_point_replies', n);
  delete from review_points where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('review_points', n);
  delete from risk_assessments where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('risk_assessments', n);
  delete from engagement_area_assignments where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('engagement_area_assignments', n);
  delete from risk_approvals where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('risk_approvals', n);
  delete from signed_prior_figures where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('signed_prior_figures', n);
  delete from independence_conclusions where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('independence_conclusions', n);
  delete from independence_confirmations where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('independence_confirmations', n);
  delete from sign_offs where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('sign_offs', n);
  delete from audit_opinions where engagement_id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('audit_opinions', n);
  delete from engagements where id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('engagements', n);
  if n <> 1 then raise exception 'The engagement could not be removed.'; end if;
  return jsonb_build_object('counts', v_counts, 'acceptanceApproved', v_accept, 'planningApproved', v_plan, 'eqSigned', v_eq);
end;
$$;

revoke all on function discard_sample_engagement(uuid, text) from public;
grant execute on function discard_sample_engagement(uuid, text) to app_user;
