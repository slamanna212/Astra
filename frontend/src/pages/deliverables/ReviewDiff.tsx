import { useMemo, useState } from 'react';
import { Button, Group, NativeSelect, Pagination, Stack, Text, Textarea } from '@mantine/core';

type Line = { text: string; old?: number; new?: number };
export type ReviewFile = { path: string; previous?: string; status: string; lines: Line[] };
export type Notes = Record<string, string>;
type Row = [Line | undefined, Line?];

function pair(lines: Line[]): Row[] {
  const rows: Row[] = [];
  let next = 0;
  for (const line of lines) {
    if (line.text.startsWith('-')) rows.push([line]);
    else if (line.text.startsWith('+')) {
      if (next < rows.length) rows[next]![1] = line;
      else rows.push([undefined, line]);
      next++;
    } else {
      rows.push([line, line]);
      next = rows.length;
    }
  }
  return rows;
}

const size = 100;
export function ReviewDiff({ files, notes, update, busy }: {
  files: ReviewFile[]; notes: Notes; update: (notes: Notes) => void; busy: boolean;
}) {
  const [split, setSplit] = useState(false);
  const [index, select] = useState(0);
  const [page, setPage] = useState(1);
  const file = files[index]!;
  const rows = useMemo<Row[]>(() => split ? pair(file.lines) : file.lines.map(line => [line]), [file, split]);

  function cell(line?: Line, side?: 'old' | 'new') {
    if (!line) return <td />;
    const color = line.text.startsWith('+') ? 'green' : line.text.startsWith('-') ? 'red' : null;
    return <td style={{verticalAlign:'top', background: color ? `var(--mantine-color-${color}-light)` : undefined}}>
      {(['old','new'] as const).map(key => {
        if ((side && key !== side) || !line[key]) return null;
        const name = `${key === 'old' && file.previous ? file.previous : file.path} ${key}:${line[key]}`;
        return <button key={key} disabled={busy} aria-label={`Comment on ${name}`} title={`Comment on ${name}`}
          onClick={() => update({...notes, [name]: notes[name] ?? ''})}>{line[key]} +</button>;
      })}
      <code style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{line.text}</code>
    </td>;
  }
  return <Stack gap="xs">
    <NativeSelect label="Changed file" value={String(index)} onChange={e=>{select(Number(e.currentTarget.value));setPage(1);}}
      data={files.map((f,i)=>({value:String(i),label:`${f.status} · ${f.previous ? f.previous+' → ' : ''}${f.path}`}))} />
    <Group>{['Unified','Split'].map(mode => <Button key={mode} size="xs" aria-pressed={split === (mode==='Split')}
      variant={split === (mode==='Split')?'filled':'light'} onClick={()=>{setSplit(mode==='Split');setPage(1);}}>{mode}</Button>)}
      <Text size="sm">Select a line number to comment.</Text>
    </Group>
    {rows.length > size && <Pagination total={Math.ceil(rows.length/size)} value={page} onChange={setPage} />}
    {!rows.length && <Text>Patch unavailable</Text>}
    <div style={{maxHeight:'45vh',overflow:'auto'}} key={`${index}-${page}-${split}`}>
      <table style={{tableLayout:'fixed',width:'100%'}} aria-label={file.path}>
        {split && <thead><tr><th>Base</th><th>Head</th></tr></thead>}
        <tbody>{rows.slice((page-1)*size,page*size).map(([left,right],i)=><tr key={i}>
          {cell(left,split?'old':undefined)}{split && cell(right,'new')}
        </tr>)}</tbody>
      </table>
    </div>
    {Object.entries(notes).map(([name,value])=><Textarea key={name} label={name} disabled={busy} value={value}
      onChange={e=>update({...notes,[name]:e.currentTarget.value})}/>)}
  </Stack>;
}
