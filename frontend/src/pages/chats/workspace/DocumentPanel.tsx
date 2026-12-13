import { Button, Drawer, Group, Stack, Text, Textarea } from '@mantine/core';
import { useState } from 'react';
export function DocumentPanel({
  title,
  text,
  onReference,
}: {
  title: string;
  text: string;
  onReference: (s: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(text);
  const [versions, setVersions] = useState([text]);
  const [index, setIndex] = useState(0);
  const [selection, setSelection] = useState('');
  return (
    <>
      <Button size="compact-xs" variant="subtle" color="gray" onClick={() => setOpen(true)}>
        Open as document
      </Button>
      <Drawer
        opened={open}
        onClose={() => setOpen(false)}
        title={title}
        position="right"
        size="min(100vw, 48rem)"
        withOverlay={false}
        trapFocus={false}
        lockScroll={false}
      >
        <Stack>
          <Text size="xs" c="dimmed">
            Local drafts only. Download before leaving this view.
          </Text>
          <Textarea
            label="Draft"
            autosize
            minRows={10}
            maxRows={20}
            value={draft}
            onChange={(e) => {
              setDraft(e.currentTarget.value);
              setSelection('');
            }}
            onSelect={(e) => {
              const el = e.currentTarget;
              setSelection(el.value.slice(el.selectionStart, el.selectionEnd));
            }}
          />
          <Group>
            <Button
              size="xs"
              disabled={!selection}
              onClick={() => {
                onReference(selection);
                setOpen(false);
              }}
            >
              Add selection to composer
            </Button>
            <Button
              size="xs"
              variant="light"
              disabled={versions.at(-1) === draft || versions.length >= 20}
              onClick={() => {
                setVersions([...versions, draft]);
                setIndex(versions.length);
              }}
            >
              Keep version
            </Button>
            <Button
              component="a"
              download="astra-draft.md"
              size="xs"
              variant="light"
              href={`data:text/plain;charset=utf-8,${encodeURIComponent(draft.replace(/[\uD800-\uDFFF]/gu, '�'))}`}
            >
              Download
            </Button>
          </Group>
          <Group>
            <select
              aria-label="Compare version"
              value={index}
              onChange={(e) => setIndex(+e.currentTarget.value)}
            >
              {versions.map((_, i) => (
                <option key={i} value={i}>
                  {i === 0 ? 'Original' : `Draft ${i}`}
                </option>
              ))}
            </select>
            <Button
              size="xs"
              variant="subtle"
              onClick={() => {
                setDraft(versions[index]!);
                setSelection('');
              }}
            >
              Restore version
            </Button>
          </Group>
          <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{versions[index]}</pre>
        </Stack>
      </Drawer>
    </>
  );
}
