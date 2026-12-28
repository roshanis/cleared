import { NextResponse } from "next/server";
import { toCsv } from "@/lib/csv";
import { canExport } from "@/lib/roles";
import { getSession } from "@/lib/session";
import { auditRows } from "@/lib/audit-export";
import { getDb } from "@/lib/store";

/** Full audit export; see auditRows for the columns. */
export async function GET() {
  const session = await getSession();
  if (!session || !canExport(session.role)) {
    return NextResponse.json(
      { error: "Only compliance staff can export the audit log." },
      { status: 403 },
    );
  }
  const db = await getDb();
  const rows = auditRows(db);

  return new NextResponse(toCsv(rows), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="cleared-audit.csv"',
    },
  });
}
