import { callRpc, readBody, reply } from "../../../../../../../lib/matches/server";
import { isUuid } from "../../../../../../../lib/matches/validation";
import { poolSaveInput } from "../../../../../../../lib/tournaments/pool-validation";

type Context = { params: Promise<{ id: string; categoryId: string }> };

export async function GET(_request: Request, { params }: Context) {
  const { id, categoryId } = await params;
  return isUuid(id) && isUuid(categoryId)
    ? callRpc("read_category_pools", { p_tournament_id: id, p_category_id: categoryId })
    : reply("invalid", 400);
}

export async function POST(request: Request, { params }: Context) {
  const { id, categoryId } = await params;
  const input = poolSaveInput(id, categoryId, await readBody(request, 262144));
  return input ? callRpc("save_category_pools", input) : reply("invalid", 400);
}
