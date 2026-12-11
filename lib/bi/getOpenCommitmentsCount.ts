import { postQuery } from "./api";

export async function getOpenCommitmentsCount(): Promise<number> {
  const payload = {
    table: "commitments",
    dimensions: ["numero", "status"],
    metrics: [],
    limit: 1000,
  };
  const response = await postQuery(payload);
  const rows = response.rows || [];
  const pendentes = rows.filter((row: any) => {
    const status = String(row.status ?? "").toLowerCase();
    return status.includes("pendente");
  });
  const uniqueCommitments = new Set(
    pendentes
      .map((row: any) => String(row.numero ?? "").trim())
      .filter((value: string) => value.length > 0)
  );
  return uniqueCommitments.size;
}
