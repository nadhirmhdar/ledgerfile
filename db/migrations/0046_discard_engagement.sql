-- Removing a mistaken or sample engagement (owner decision 2026-12-07).
--
-- What it adds: one function, discard_engagement(engagement, typed client name). No table, column, grant on a table or trigger changes.
-- Safe for db:setup-hosted on the live database: nothing existing is changed, and the old code never calls the function.
--
-- It removes an OPEN, unarchived engagement of the caller's firm that nobody has signed off, approved or performed work on and that holds no stored
-- file. It never removes a locked or archived file (those go only through the two-person retention deletion, purge_engagement), never removes a
-- client, and never touches audit_log. purge_engagement, retention_counts and engagements_archive_guard are unchanged.
--
-- MAPPING APPROVAL DOES NOT BLOCK, on purpose: a trial balance imported for the wrong period or client is the usual mistake, approving the mappings
-- is part of that import, and the number removed is kept in the audit entry.
--
-- With a null name it only CHECKS: it returns {"blocker": the reason it would refuse, or null} and changes nothing, so the page and the removal give
-- the same reasons from one place. The role is not known to the database (only the firm is), so the application refuses anyone below partner.
create function discard_engagement(p_engagement uuid, p_confirmed_name text) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_firm uuid := current_firm_id();
  v_eng engagements%rowtype;
  v_client text;
  v_later engagements%rowtype;
  v_blocker text;
  v_work text;
  v_files text;
  v_counts jsonb := '{}'::jsonb;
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
    -- The lock above stops new rows (each needs this engagement, a new file included). These stop a marker being set on a row that is about to be
    -- deleted, between the checks and the deletes.
    perform 1 from audit_procedures where engagement_id = p_engagement and firm_id = v_firm for update;
    perform 1 from test_schedules where engagement_id = p_engagement and firm_id = v_firm for update;
    perform 1 from confirmations where engagement_id = p_engagement and firm_id = v_firm for update;
    perform 1 from journal_tests where engagement_id = p_engagement and firm_id = v_firm for update;
  end if;

  select name into v_client from clients where id = v_eng.client_id and firm_id = v_firm;
  select * into v_later from engagements where prior_engagement_id = p_engagement and firm_id = v_firm order by period_start limit 1;
  v_work := case
    when exists (select 1 from sign_offs where engagement_id = p_engagement and firm_id = v_firm) then 'a lead sheet has been signed off'
    when exists (select 1 from risk_approvals where engagement_id = p_engagement and firm_id = v_firm) then 'the risk assessment has been approved'
    when exists (select 1 from independence_confirmations where engagement_id = p_engagement and firm_id = v_firm) then 'an independence confirmation has been recorded'
    when exists (select 1 from independence_conclusions where engagement_id = p_engagement and firm_id = v_firm) then 'an independence conclusion has been recorded'
    when exists (select 1 from audit_opinions where engagement_id = p_engagement and firm_id = v_firm) then 'an audit opinion has been recorded'
    when exists (select 1 from signed_prior_figures where engagement_id = p_engagement and firm_id = v_firm) then 'signed prior-year figures have been recorded'
    when exists (select 1 from audit_procedures where engagement_id = p_engagement and firm_id = v_firm and (performed_by is not null or performed_at is not null or reviewed_by is not null or reviewed_at is not null)) then 'a procedure or checklist step has been performed or reviewed'
    when exists (select 1 from test_schedules where engagement_id = p_engagement and firm_id = v_firm and (prepared_by is not null or prepared_at is not null or reviewed_by is not null or reviewed_at is not null)) then 'a test schedule has been prepared or reviewed'
    when exists (select 1 from confirmations where engagement_id = p_engagement and firm_id = v_firm and (prepared_by is not null or prepared_at is not null or reviewed_by is not null or reviewed_at is not null)) then 'a confirmation has been prepared or reviewed'
    when exists (select 1 from journal_tests where engagement_id = p_engagement and firm_id = v_firm and (tested_by is not null or tested_at is not null)) then 'a journal entry has been tested'
    when v_eng.acceptance_approved_by is not null then 'the partner has approved client acceptance'
    when v_eng.planning_approved_by is not null then 'the partner has approved the planning'
    when v_eng.eq_signed_by is not null then 'the quality review has been signed'
  end;
  v_files := case
    when exists (select 1 from working_papers where engagement_id = p_engagement and firm_id = v_firm) then 'a working paper'
    when exists (select 1 from client_request_files where engagement_id = p_engagement and firm_id = v_firm) then 'a file on a client request'
    when exists (select 1 from confirmation_files where engagement_id = p_engagement and firm_id = v_firm) then 'a file on a confirmation'
    when exists (select 1 from pending_uploads where engagement_id = p_engagement and firm_id = v_firm) then 'an upload that has not finished'
  end;
  v_blocker := case
    when v_eng.status <> 'open' or v_eng.archived_at is not null then 'Only an open engagement can be removed. Locked and archived files follow the retention rules.'
    when p_confirmed_name is not null and p_confirmed_name is distinct from v_client then 'The name typed does not match the client''s name.'
    when v_later.id is not null then 'Remove the engagement for ' || to_char(v_later.period_start, 'YYYY-MM-DD') || ' to ' || to_char(v_later.period_end, 'YYYY-MM-DD') || ' first: it was rolled forward from this one.'
    when v_work is not null then 'This engagement cannot be removed: ' || v_work || '.'
    when v_files is not null then 'This engagement cannot be removed: it holds ' || v_files || '.'
  end;
  if p_confirmed_name is null then return jsonb_build_object('blocker', v_blocker); end if;
  if v_blocker is not null then raise exception '%', v_blocker; end if;

  -- Children first, as purge_engagement does. The tables checked above are not deleted from: their foreign keys fail the whole call if a row appeared.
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
  delete from engagements where id = p_engagement and firm_id = v_firm; get diagnostics n = row_count; v_counts := v_counts || jsonb_build_object('engagements', n);
  if n <> 1 then raise exception 'The engagement could not be removed.'; end if;
  return jsonb_build_object('counts', v_counts);
end;
$$;

revoke all on function discard_engagement(uuid, text) from public;
grant execute on function discard_engagement(uuid, text) to app_user;
