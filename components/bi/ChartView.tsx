"use client";

import type { Column, Metric } from "@/lib/bi/schemas";
import type { ChartType } from "@/lib/bi/schemas";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type ChartViewProps = {
  type: ChartType;
  columns: Column[];
  dimensions: string[];
  metrics: Metric[];
  rows: Array<Record<string, unknown>>;
};

const palette = ["#0ea5e9", "#22c55e", "#f97316", "#e11d48", "#8b5cf6", "#0f172a"];

export function ChartView({ type, columns, dimensions, metrics, rows }: ChartViewProps) {
  if (!rows.length) {
    return <p className="text-sm text-[var(--app-text-muted)]">Sem dados para visualizar.</p>;
  }

  const dimension = dimensions[0];
  const metric = metrics[0];
  const dimensionType = columns.find((column) => column.name === dimension)?.type;

  const invalidMessage = getInvalidMessage(type, dimensions, metrics, dimensionType);
  if (invalidMessage) {
    return <p className="text-sm text-rose-600">{invalidMessage}</p>;
  }

  if (!dimension || !metric) return null;

  if (type === "line") {
    return (
      <ResponsiveContainer width="100%" height={320}>
        <LineChart data={rows}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey={dimension} />
          <YAxis />
          <Tooltip />
          <Legend />
          <Line type="monotone" dataKey={metric.as} stroke={palette[0]} strokeWidth={2} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    );
  }

  if (type === "area") {
    return (
      <ResponsiveContainer width="100%" height={320}>
        <AreaChart data={rows}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey={dimension} />
          <YAxis />
          <Tooltip />
          <Legend />
          <Area type="monotone" dataKey={metric.as} stroke={palette[0]} fill={palette[0]} fillOpacity={0.2} />
        </AreaChart>
      </ResponsiveContainer>
    );
  }

  if (type === "bar") {
    return (
      <ResponsiveContainer width="100%" height={320}>
        <BarChart data={rows}>
          <CartesianGrid strokeDasharray="3 3" />
          <XAxis dataKey={dimension} />
          <YAxis />
          <Tooltip />
          <Legend />
          <Bar dataKey={metric.as} fill={palette[1]} radius={[4, 4, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    );
  }

  const pieData = rows.map((row) => ({
    name: String(row[dimension] ?? "-") as string,
    value: Number(row[metric.as] ?? 0),
  }));

  return (
    <ResponsiveContainer width="100%" height={320}>
      <PieChart>
        <Tooltip />
        <Legend />
        <Pie data={pieData} dataKey="value" nameKey="name" outerRadius={110}>
          {pieData.map((entry, index) => (
            <Cell key={`${entry.name}-${index}`} fill={palette[index % palette.length]} />
          ))}
        </Pie>
      </PieChart>
    </ResponsiveContainer>
  );
}

function getInvalidMessage(
  type: ChartType,
  dimensions: string[],
  metrics: Metric[],
  dimensionType?: string
) {
  if (metrics.length !== 1 || dimensions.length !== 1) {
    return "Para gerar grafico, selecione 1 dimensao e 1 metrica.";
  }
  if ((type === "line" || type === "area") && dimensionType !== "date") {
    return "Para grafico de linha/area selecione uma dimensao do tipo date.";
  }
  if ((type === "bar" || type === "pie") && dimensionType === "date") {
    return "Para grafico de barras/pizza selecione dimensao categorica.";
  }
  return null;
}
