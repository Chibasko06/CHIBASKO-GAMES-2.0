begin transaction read only;
set local statement_timeout='5s';
with audit as (
 select id,is_published,
  position(chr(8212) in question)>0 or question ~* '&mdash;|&#0*8212;|&#x0*2014;|\\u\{?2014\}?' as question_affected,
  position(chr(8212) in answer)>0 or answer ~* '&mdash;|&#0*8212;|&#x0*2014;|\\u\{?2014\}?' as answer_affected
 from public.faq_entries
)
select * from audit where question_affected or answer_affected order by id;
rollback;
