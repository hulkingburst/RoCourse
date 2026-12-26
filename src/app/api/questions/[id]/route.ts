import { NextResponse } from "next/server";
import { getQuestionDetail } from "@/lib/questions";
import { PRIVATE_JSON_HEADERS } from "@/lib/private-json";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const question = await getQuestionDetail(id).catch((error) => {
    console.error("Failed to load question", error);
    return undefined;
  });
  if (question === undefined) {
    // The database could not be read (over quota, refusing connections, down).
    return NextResponse.json(
      { error: "Unavailable", unavailable: true },
      { status: 503, headers: PRIVATE_JSON_HEADERS }
    );
  }
  if (!question) {
    return NextResponse.json({ error: "Question not found" }, { status: 404 });
  }
  return NextResponse.json({ question });
}
