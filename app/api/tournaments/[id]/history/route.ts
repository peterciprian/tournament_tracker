import { callRpc, reply } from "../../../../../lib/matches/server";
import { isUuid } from "../../../../../lib/matches/validation";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return isUuid(id) ? callRpc("read_tournament_workspace_history", { p_tournament_id: id }) : reply("invalid", 400);
}
