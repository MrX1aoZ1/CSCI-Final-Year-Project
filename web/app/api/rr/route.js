import { runRoundRobin } from "../../../server/programs.js";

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
    return Response.json(
      await runRoundRobin({
        values: body.values,
        order: body.order,
        picks: body.picks,
        mode: body.mode,
      })
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "round_robin.py did not finish.";
    return Response.json({ error: message }, { status: error.statusCode || 500 });
  }
}
