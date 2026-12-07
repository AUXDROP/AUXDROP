import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { exportMyData } from "@/lib/account/service";

export const dynamic = "force-dynamic";

/** Downloads everything AUXDROP stores about the signed-in user as JSON. */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in to export your data." }, { status: 401 });
  try {
    const data = await exportMyData(user.id);
    if (!data) return NextResponse.json({ error: "Nothing to export." }, { status: 404 });
    const date = new Date().toISOString().slice(0, 10);
    return new NextResponse(JSON.stringify(data, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="auxdrop-${user.username}-${date}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    console.error("[account] export failed:", (e as Error).message);
    return NextResponse.json({ error: "Export failed. Please try again." }, { status: 500 });
  }
}
