/*
 * Date: 2026-10-30
 * Reading the category tree: getCategories (all) and getTopLevelCategories.
 * Used by create.tsx and the Discover filter sheet.
*/

import type { Db } from "@/lib/supabase";
import type { AsyncResult } from "@/lib/hooks";
import type { Category } from "@/types";

import { fail, ok, toMessage } from "./errors";

/*
* Def: getCategories
* Desc: Every category, sorted by `position` then `name`. The tree is only two
* levels -- enforced by a trigger, since a CHECK cannot run the subquery that
* asks whether a parent has a parent -- so callers group by
* `parent_category_id` without recursing.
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

/*
* Def: getTopLevelCategories
* Desc: Top-level categories only -- what the Discover bar shows before any
* drill-down. A real query rather than a client-side filter of getCategories,
* since category selection is primary navigation.
* Return: the rows with no `parent_category_id`.
*/
export async function getTopLevelCategories(db: Db): Promise<AsyncResult<Category[]>> {
  const { data, error } = await db
    .from("categories")
    .select("*")
    .is("parent_category_id", null)
    .order("position", { ascending: true });

  if (error) return fail(toMessage(error));
  return ok(data ?? []);
}
