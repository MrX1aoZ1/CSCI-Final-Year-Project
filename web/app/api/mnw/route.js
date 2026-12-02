import { runMnw } from "../../../server/programs.js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "The submitted data is not JSON." }, { status: 400 });
  }
  try {
    return Response.json(await runMnw(body.values));
  } catch (error) {
    const message = error instanceof Error ? error.message : "mnw.cpp did not return a result.";
    return Response.json({ error: message }, { status: error.statusCode || 500 });
  }
}
