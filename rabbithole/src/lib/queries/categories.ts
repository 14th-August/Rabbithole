/*
 * Date: 2026-10-30
 * Reading the categories: getCategories.
 * Used by create.tsx and the Discover filter sheet.
*/

import type { Db } from "@/lib/supabase";
import type { AsyncResult } from "@/lib/hooks";
import type { Category } from "@/types";

import { fail, ok, toMessage } from "./errors";

/*
* Def: getCategories
* Desc: Every category, sorted by `position` then `name`. The list is flat --
* Textbooks' subjects were folded into it by 20261207170000 -- though the
* `parent_category_id` column (and its two-level trigger) remain.
* Return: every row, ordered for display, or `[]` with no error.
*/
export async function getCategories(db: Db): Promise<AsyncResult<Category[]>> {
  const { data, error } = await db
    .from("categories")
    .select("*")
    .order("position", { ascending: true })
    .order("name", { ascending: true });

  if (error) return fail(toMessage(error));
  return ok(data ?? []);
}
