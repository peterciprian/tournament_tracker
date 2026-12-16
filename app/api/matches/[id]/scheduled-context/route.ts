import { callRpc, reply } from "../../../../../lib/matches/server";
import { isUuid } from "../../../../../lib/matches/validation";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return isUuid(id) ? callRpc("read_scheduled_pool_match", { p_match_id: id }) : reply("invalid", 400);
}
