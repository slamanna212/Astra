import { BarChart, DonutChart } from '@mantine/charts';
import { Center, ScrollArea, SegmentedControl, SimpleGrid, Stack, Table, Text } from '@mantine/core';
import { IconChartBar } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { browserTimeZone, getInsights } from '../../api/insights';
import { queryKeys } from '../../api/queryKeys';
import type { InsightsRange, InsightsResponse } from '../../api/types';
import { SourceBadge } from '../../components/SourceBadge';
import { EmptyState, Metric, Notice, PageBody, PageHeader, Section } from '../../components/ui';
import classes from './Insights.module.css';
import { counts } from '../chats/workspace/measure';
import {
  formatCost,
  formatCount,
  formatDateTime,
  formatPercent,
  formatShortDate,
  formatTokens,
  sessionTitle,
} from '../../lib/format';

const RANGE_OPTIONS: { value: InsightsRange; label: string }[] = [
  { value: '1', label: '24h' },
  { value: '7', label: '7d' },
  { value: '30', label: '30d' },
  { value: '90', label: '90d' },
  { value: '365', label: '1y' },
  { value: 'all', label: 'All' },
];

const TOKEN_KIND_SERIES = [
  { name: 'input_tokens', label: 'Input', color: 'blue.6' },
  { name: 'output_tokens', label: 'Output', color: 'teal.6' },
  { name: 'cache_read_tokens', label: 'Cache read', color: 'grape.6' },
  { name: 'cache_write_tokens', label: 'Cache write', color: 'orange.6' },
  { name: 'reasoning_tokens', label: 'Reasoning', color: 'yellow.6' },
];

const PALETTE = ['blue.6', 'teal.6', 'grape.6', 'orange.6', 'yellow.6', 'pink.6', 'cyan.6', 'lime.6', 'red.6', 'indigo.6'];

function paletteColor(i: number): string {
  return PALETTE[i % PALETTE.length] ?? 'gray.6';
}

/** A Section whose content sits on one borderless surface (DESIGN.md §5). */
function SectionCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Section label={title}>
      <div className={classes.surface}>{children}</div>
    </Section>
  );
}

function CardCounts() {
  const [data] = useState(() => counts());
  return <SectionCard title="Workspace cards · this browser and profile · all time">
    <Text size="sm">{data.eligible} eligible results · {data.rejected} rejected · {data.rendered} cards rendered · {data.interacted} cards used</Text>
    <Text size="xs" c="dimmed">Mounted activity only. Results can combine into one card. Reloading starts a new observation.</Text>
  </SectionCard>;
}

export default function InsightsPage() {
  const [range, setRange] = useState<InsightsRange>('30');
  const tz = useMemo(() => browserTimeZone(), []);

  const query = useQuery({
    queryKey: queryKeys.insights.report(range, tz),
    queryFn: ({ signal }) => getInsights(range, tz, signal),
    placeholderData: (prev) => prev,
  });

  return (
    <PageBody maw={1200}>
      <PageHeader title="Insights" description="Token use, estimated cost and activity across chats.">
        <SegmentedControl
          size="xs"
          withItemsBorders={false}
          aria-label="Range"
          value={range}
          onChange={(v) => setRange(v as InsightsRange)}
          data={RANGE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
        />
      </PageHeader>
      <CardCounts />
      {query.isPending && <Text size="sm" c="dimmed">Loading insights…</Text>}
      {query.isError && (
        <Notice status="failed" title="Failed to load insights">
          {query.error.message}
        </Notice>
      )}
      {query.data && query.data.totals.sessions === 0 && (
        <EmptyState icon={<IconChartBar size={18} />} title="No sessions in this range">
          Pick a longer range to see usage.
        </EmptyState>
      )}
      {query.data && query.data.totals.sessions > 0 && <InsightsBody data={query.data} />}
    </PageBody>
  );
}

type TokenUsage = { input_tokens: number; output_tokens: number; cache_read_tokens?: number; cache_write_tokens?: number };

/** Input + output + cache read/write — the one "tokens" figure every breakdown ranks and shows. */
function usageTokens(u: TokenUsage): number {
  return u.input_tokens + u.output_tokens + (u.cache_read_tokens ?? 0) + (u.cache_write_tokens ?? 0);
}

function InsightsBody({ data }: { data: InsightsResponse }) {
  const { totals, daily, models, providers, sources, auxiliary, top_sessions: topSessions } = data;

  const dailyChartData = daily.map((d) => ({ ...d, label: formatShortDate(d.date) }));
  // Rank and chart by tokens, not cost: subscription-billed providers (OpenAI, Venice) report
  // $0, so a cost chart hides them entirely. The API already sorts by tokens; sort again so the
  // charts never depend on that.
  const byTokens = <T extends TokenUsage>(rows: T[]) => [...rows].sort((a, b) => usageTokens(b) - usageTokens(a));
  const sortedModels = byTokens(models);
  const sortedProviders = byTokens(providers);
  const sortedTopSessions = byTokens(topSessions);
  const modelChartData = sortedModels.slice(0, 8).map((m) => ({
    model: m.model,
    tokens: usageTokens(m),
  }));
  const providerDonutData = sortedProviders.map((p, i) => ({
    name: p.provider,
    value: usageTokens(p),
    color: paletteColor(i),
  }));

  return (
    <Stack gap="lg">
      <div className={classes.metrics}>
        <Metric label="Total tokens" value={formatTokens(totals.total_tokens)} />
        <Metric
          label="Est. cost"
          value={formatCost(totals.estimated_cost_usd)}
          suffix={totals.auxiliary_estimated_cost_usd > 0 ? `${formatCost(totals.auxiliary_estimated_cost_usd)} auxiliary` : undefined}
        />
        <Metric label="Sessions" value={formatCount(totals.sessions)} />
        <Metric label="Cache hit rate" value={formatPercent(totals.cache_hit_rate)} />
        <Metric label="Tool calls" value={formatCount(totals.tool_calls)} />
        <Metric label="API calls" value={formatCount(totals.api_calls)} />
      </div>
      <SectionCard title="Daily tokens">
        <BarChart
          h={260}
          data={dailyChartData}
          dataKey="label"
          type="stacked"
          series={TOKEN_KIND_SERIES}
          withLegend
          valueFormatter={(v) => formatTokens(v)}
        />
      </SectionCard>

      <SectionCard title="Daily cost">
        <BarChart
          h={220}
          data={dailyChartData}
          dataKey="label"
          series={[{ name: 'estimated_cost_usd', label: 'Est. cost', color: 'teal.6' }]}
          valueFormatter={(v) => formatCost(v)}
        />
      </SectionCard>

      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
        <SectionCard title="By model">
          <Stack gap="md">
            <BarChart
              h={Math.max(120, modelChartData.length * 36)}
              data={modelChartData}
              dataKey="model"
              orientation="vertical"
              series={[{ name: 'tokens', label: 'Tokens', color: 'teal.6' }]}
              valueFormatter={(v) => formatTokens(v)}
              withLegend={false}
              yAxisProps={{ width: 110, tickFormatter: (v: string) => (v.length > 16 ? `${v.slice(0, 15)}…` : v) }}
            />
            <ScrollArea.Autosize mah={260}>
              <Table.ScrollContainer minWidth={420}>
                <Table highlightOnHover className={classes.table}>
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Model</Table.Th>
                      <Table.Th>Sessions</Table.Th>
                      <Table.Th>Tokens</Table.Th>
                      <Table.Th>Cost</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {sortedModels.map((m) => (
                      <Table.Tr key={m.model}>
                        <Table.Td>{m.model}</Table.Td>
                        <Table.Td>{formatCount(m.sessions)}</Table.Td>
                        <Table.Td>{formatTokens(usageTokens(m))}</Table.Td>
                        <Table.Td>{formatCost(m.estimated_cost_usd)}</Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
            </ScrollArea.Autosize>
          </Stack>
        </SectionCard>

        <SectionCard title="By provider">
          <Stack gap="md">
            {providerDonutData.some((p) => p.value > 0) ? (
              <Center>
                <DonutChart data={providerDonutData} withLabelsLine withLabels valueFormatter={(v) => formatTokens(v)} />
              </Center>
            ) : (
              <Text c="dimmed" size="sm">No token data for this range.</Text>
            )}
            <Table.ScrollContainer minWidth={420}>
              <Table highlightOnHover className={classes.table}>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Provider</Table.Th>
                    <Table.Th>Sessions</Table.Th>
                    <Table.Th>Tokens</Table.Th>
                    <Table.Th>Cost</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {sortedProviders.map((p) => (
                    <Table.Tr key={p.provider}>
                      <Table.Td>{p.provider}</Table.Td>
                      <Table.Td>{formatCount(p.sessions)}</Table.Td>
                      <Table.Td>{formatTokens(usageTokens(p))}</Table.Td>
                      <Table.Td>{formatCost(p.estimated_cost_usd)}</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          </Stack>
        </SectionCard>
      </SimpleGrid>

      <SimpleGrid cols={{ base: 1, lg: 2 }} spacing="md">
        <SectionCard title="Auxiliary task spend">
          {auxiliary.length === 0 ? (
            <Text c="dimmed" size="sm">
              No auxiliary (title generation, compression, background review, ...) usage in this range.
            </Text>
          ) : (
            <Table.ScrollContainer minWidth={380}>
              <Table highlightOnHover className={classes.table}>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Task</Table.Th>
                    <Table.Th>Sessions</Table.Th>
                    <Table.Th>Tokens</Table.Th>
                    <Table.Th>Cost</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {auxiliary.map((a) => (
                    <Table.Tr key={a.task}>
                      <Table.Td>{a.task}</Table.Td>
                      <Table.Td>{formatCount(a.sessions)}</Table.Td>
                      <Table.Td>{formatTokens(a.input_tokens + a.output_tokens)}</Table.Td>
                      <Table.Td>{formatCost(a.estimated_cost_usd)}</Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Table.ScrollContainer>
          )}
        </SectionCard>

        <SectionCard title="By source">
          <Table.ScrollContainer minWidth={460}>
            <Table highlightOnHover className={classes.table}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Source</Table.Th>
                  <Table.Th>Sessions</Table.Th>
                  <Table.Th>Messages</Table.Th>
                  <Table.Th>Tokens</Table.Th>
                  <Table.Th>Cost</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {sources.map((s) => (
                  <Table.Tr key={s.source}>
                    <Table.Td>
                      <SourceBadge source={s.source} />
                    </Table.Td>
                    <Table.Td>{formatCount(s.sessions)}</Table.Td>
                    <Table.Td>{formatCount(s.messages)}</Table.Td>
                    <Table.Td>{formatTokens(s.input_tokens + s.output_tokens)}</Table.Td>
                    <Table.Td>{formatCost(s.estimated_cost_usd)}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </SectionCard>
      </SimpleGrid>

      <SectionCard title="Top sessions by tokens">
        <ScrollArea.Autosize mah={400}>
          <Table.ScrollContainer minWidth={560}>
            <Table highlightOnHover className={classes.table}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Session</Table.Th>
                  <Table.Th>Source</Table.Th>
                  <Table.Th>Model</Table.Th>
                  <Table.Th>Started</Table.Th>
                  <Table.Th>Tokens</Table.Th>
                  <Table.Th>Cost</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {sortedTopSessions.map((s) => (
                  <Table.Tr key={s.id}>
                    <Table.Td>
                      <Link to={`/chats/${encodeURIComponent(s.id)}`}>{sessionTitle(s)}</Link>
                    </Table.Td>
                    <Table.Td>{s.source && <SourceBadge source={s.source} />}</Table.Td>
                    <Table.Td>{s.model ?? '—'}</Table.Td>
                    <Table.Td>{formatDateTime(s.started_at)}</Table.Td>
                    <Table.Td>{formatTokens(usageTokens(s))}</Table.Td>
                    <Table.Td>{formatCost(s.estimated_cost_usd)}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          </Table.ScrollContainer>
        </ScrollArea.Autosize>
      </SectionCard>
    </Stack>
  );
}
