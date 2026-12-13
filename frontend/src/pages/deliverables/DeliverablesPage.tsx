import { useState } from 'react';
import { Alert, Anchor, Button, Group, Paper, Stack, Tabs, Text, Textarea, TextInput, Title } from '@mantine/core';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router';
import { apiFetch, buildUrl } from '../../api/client';
import { currentProfile } from '../../lib/profileScope';
import { ReviewDiff, type Notes, type ReviewFile } from './ReviewDiff';

const root = '/deliverables';
const review = `${root}/review`;
type Revision = { id: string; path: string; session?: string; task?: string; created: string; version: number };
type Proposal = { repo: string; base: string; head: string; title: string };
type Decision = { id: string; sha: string; base_sha: string };
type Entry = Decision & { proposal: Proposal; status: string; comment?: string; url?: string };

function Problem({ error }: {error: Error | null}) {
  return error && <Alert color="red" role="alert">{error.message}</Alert>;
}

function Artifacts() {
  const [params] = useSearchParams();
  const [session, setSession] = useState(params.get('session') ?? '');
  const [task, setTask] = useState(params.get('task') ?? '');
  const [path, setPath] = useState('');
  const [selected, select] = useState('');
  const list = useQuery({ queryKey: [root, session, task], queryFn: () =>
    apiFetch<Revision[]>(root, { query: { session, task } }) });
  const item = list.data?.find(row => row.id === selected) ?? list.data?.[0];
  const url = `${root}/${item?.id}`;
  const preview = useQuery({ queryKey: [url], enabled: !!item, queryFn: () => apiFetch<{text:string}>(url) });
  const capture = useMutation({ mutationFn: () => apiFetch<Revision>(root, {
    method: 'POST', body: {path, session: session || null, task: task || null},
  }), onSuccess: row => { select(row.id); void list.refetch(); } });
  return <Stack pt="md">
    <Text size="sm" c="dimmed">Filter by session or task. New revisions use these same links.</Text>
    <Group grow>
      <TextInput label="Session ID" value={session} onChange={e=>setSession(e.currentTarget.value)} />
      <TextInput label="Task ID" value={task} onChange={e=>setTask(e.currentTarget.value)} />
    </Group>
    <Group align="end">
      <TextInput flex={1} label="Workspace file" placeholder="reports/notes.md" value={path} onChange={e=>setPath(e.currentTarget.value)} />
      <Button disabled={!path.trim()} loading={capture.isPending} onClick={()=>capture.mutate()}>Save revision</Button>
    </Group>
    <Problem error={list.error ?? capture.error ?? preview.error} />
    {list.isPending && <Text>Loading revisions…</Text>}
    {list.data?.length === 0 && <Text>No revisions yet. Save a text or source file up to 256 KiB.</Text>}
    <Group>{list.data?.map(row => <Button key={row.id} size="xs" variant={item?.id===row.id?'filled':'light'} onClick={()=>select(row.id)}>
      {row.path} · v{row.version}
    </Button>)}</Group>
    {item && <Paper withBorder p="md">
      <Group justify="space-between">
        <Text fw={600}>{item.path} · v{item.version} · {item.created} UTC</Text>
        <Anchor href={buildUrl(`${url}/download`)}>Download</Anchor>
      </Group>
      <Group>
        {item.session && <Anchor component={Link} to={`/chats/${encodeURIComponent(item.session)}`}>Session {item.session}</Anchor>}
        {item.task && <Anchor component={Link} to={`/tasks?task=${encodeURIComponent(item.task)}`}>Task {item.task}</Anchor>}
      </Group>
      <pre style={{overflow:'auto'}}>{preview.data?.text}</pre>
    </Paper>}
  </Stack>;
}

function Review() {
  const [form, setForm] = useState<Proposal>({repo:'slamanna212/',base:'main',head:'',title:''});
  const [comment, setComment] = useState('');
  const [intended, setIntended] = useState('');
  const [deletions, setDeletions] = useState('');
  const [notes, setNotes] = useState<Notes>({});
  const paths = (text:string) => text.split('\n').map(path=>path.trim()).filter(Boolean);
  const message = [comment.trim(), ...Object.entries(notes).filter(([,v])=>v.trim()).map(([name,v])=>`${name} — ${v.trim()}`)].filter(Boolean).join('\n\n');
  const history = useQuery({queryKey:[review], queryFn:()=>apiFetch<Entry[]>(`${review}/history`)});
  const diff = useMutation({mutationFn:()=>apiFetch<Decision & {files:ReviewFile[];blockers:string[]}>(`${review}/diff`,{method:'POST',body:{...form,intended:paths(intended),deletions:paths(deletions)}})});
  const decide = useMutation({mutationFn:(action:'changes'|'approve')=>{
    const {id,sha,base_sha}=diff.data!;
    return apiFetch(`${review}/${action}`,{method:'POST',body:{id,sha,base_sha,comment:action==='changes'?message:undefined}});
  },onSuccess:()=>{diff.reset();setNotes({});setComment('');},onSettled:()=>{void history.refetch();}});
  function invalidate() { diff.reset(); decide.reset(); setComment(''); setNotes({}); }
  const busy = diff.isPending || decide.isPending;
  const labels = {repo:'Repository',base:'Base branch',head:'Head branch',title:'PR title'};
  return <Stack pt="md">
    <Group grow>{(Object.keys(labels) as (keyof Proposal)[]).map(key =>
      <TextInput key={key} label={labels[key]} value={form[key]} disabled={busy} onChange={event=>{
        setForm({...form,[key]:event.currentTarget.value}); invalidate();
      }} />)}</Group>
    <Group grow>
      <Textarea label="Intended paths" description="One per line, including deletions and both sides of renames." disabled={busy} value={intended} onChange={e=>{setIntended(e.currentTarget.value);invalidate();}} />
      <Textarea label="Expected deletions" description="Repeat only paths to remove, one per line." disabled={busy} value={deletions} onChange={e=>{setDeletions(e.currentTarget.value);invalidate();}} />
    </Group>
    <Button disabled={busy || !Object.values(form).every(v=>v.trim())} onClick={()=>{invalidate();diff.mutate();}}>Load diff</Button>
    <Problem error={diff.error ?? decide.error ?? history.error} />
    {diff.data && <Paper p="md" withBorder>
      <Stack>
        <Text style={{overflowWrap:'anywhere'}}>{form.head} @ {diff.data.sha} → {form.base} @ {diff.data.base_sha}</Text>
        {diff.data.blockers.length > 0 && <Alert color="red" title="Approval blocked">{diff.data.blockers.map(reason=><Text key={reason}>{reason}</Text>)}</Alert>}
        <ReviewDiff key={diff.data.id} files={diff.data.files} notes={notes} update={setNotes} busy={busy} />
        <Textarea label="Change request (saved in Astra)" value={comment} onChange={e=>setComment(e.currentTarget.value)} />
        <Text size="sm">Approval creates a separate branch at this exact commit and opens a PR via Voyager. No merge. Review expires after 15 minutes.</Text>
        <Group>
          <Button variant="light" disabled={busy || !message || message.length>4000} onClick={()=>decide.mutate('changes')}>Request changes</Button>
          {message.length>4000 && <Text c="red">Shorten comments to 4,000 characters.</Text>}
          <Button disabled={busy || !!message || !!diff.data.blockers.length} onClick={()=>decide.mutate('approve')}>Approve and create PR</Button>
        </Group>
      </Stack>
    </Paper>}
    <Title order={3}>Review history</Title>
    {history.data?.map(row => <Paper key={row.id} p="sm" withBorder>
      <Text>{row.proposal.title} · {row.proposal.repo} · {row.sha.slice(0,12)} · {row.status}</Text>
      {row.comment && <Text style={{whiteSpace:'pre-wrap'}}>{row.comment}</Text>}
      {row.url && <Anchor href={row.url}>View PR</Anchor>}
    </Paper>)}
  </Stack>;
}

export default function DeliverablesPage() {
  return <Stack p="md" h="100%" style={{overflow:'auto'}}>
    <Title order={2}>Deliverables</Title>
    <Tabs defaultValue="artifacts" keepMounted={false}>
      <Tabs.List>
        <Tabs.Tab value="artifacts">Artifacts</Tabs.Tab>
        {currentProfile==='default' && <Tabs.Tab value="review">GitHub review</Tabs.Tab>}
      </Tabs.List>
      <Tabs.Panel value="artifacts"><Artifacts /></Tabs.Panel>
      {currentProfile==='default' && <Tabs.Panel value="review"><Review /></Tabs.Panel>}
    </Tabs>
  </Stack>;
}
