import { callRpc, reply } from "../../../../../../../lib/matches/server";
import { isUuid } from "../../../../../../../lib/matches/validation";

type Context = { params: Promise<{ id: string; categoryId: string }> };

export async function GET(_request: Request, { params }: Context) {
  const { id, categoryId } = await params;
  return isUuid(id) && isUuid(categoryId)
    ? callRpc("read_category_advancement", { p_tournament_id: id, p_category_id: categoryId }, 200)
    : reply("invalid", 400);
}
