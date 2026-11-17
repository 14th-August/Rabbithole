/*
 * Date: 2026-10-28
 * supabase: builds the client, persists the session, and keeps tokens refreshed.
 * Used by every screen and query; `Db` is the type every query function takes.
*/

// AsyncStorage caps a session at 2048 bytes and this app already hits it;
// localStorage over SQLite does not.
import "expo-sqlite/localStorage/install";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { AppState, Platform } from "react-native";

import type { Database } from "@/types";

/*
* Def: Db
* Desc: The typed client, as a type -- not the singleton below. This module
* imports expo-sqlite, which needs the native bridge, so a module-level
* singleton would make the query layer untestable from plain Node; and testing
* RLS means running the same query as two users at once, which needs two
* clients. `import type` is safe from Node -- TypeScript erases it entirely.
*/
export type Db = SupabaseClient<Database>;

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.EXPO_PUBLIC_SUPABASE_KEY;

// Failing here beats failing on the first query with a confusing network error.
// A missing .env is the most likely cause on a fresh clone.
if (!supabaseUrl || !supabaseKey) {
  throw new Error(
    "Missing EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_KEY. " +
      "Check your .env file and restart the bundler."
  );
}

/** The shared client every screen imports directly -- `Db` above is for
 *  queries, so the query layer stays testable without this module. */
export const supabase = createClient<Database>(supabaseUrl, supabaseKey, {
  auth: {
    storage: localStorage,
    autoRefreshToken: true,
    persistSession: true,
    // Leaving this for web scalability later on.
    detectSessionInUrl: Platform.OS === "web",
  },
});

// Nothing refreshes tokens while the app is backgrounded. Without this we 404.
if (Platform.OS !== "web") {
  AppState.addEventListener("change", (state) => {
    if (state === "active") {
      supabase.auth.startAutoRefresh();
    } else {
      supabase.auth.stopAutoRefresh();
    }
  });
}
