// Boogie's To Do: tasks the owner types in. Automatic items (bills, receipts, stock) aren't stored
// here; Home works those out from live data. Owner only (row level security enforces it).
import { supabase } from "@/ops/lib/supabase"
import { addDays, tsDay, today } from "@/ops/lib/format"

export type Todo = { id: string; body: string; due_on: string | null; done_at: string | null; created_at: string }
const SELECT = "id, body, due_on, done_at, created_at"
export const DONE_DAYS = 7

/** Every open task, plus the ones finished in the last week. */
export async function listTodos(): Promise<Todo[]> {
  const [open, done] = await Promise.all([
    supabase.from("ops_todos").select(SELECT).is("done_at", null).order("created_at", { ascending: false }).limit(500),
    supabase.from("ops_todos").select(SELECT).gte("done_at", addDays(today(), -DONE_DAYS)).order("done_at", { ascending: false }).limit(50),
  ])
  if (open.error) throw open.error
  if (done.error) throw done.error
  return [...(open.data as Todo[]), ...(done.data as Todo[])]
}

export async function addTodo(body: string, due_on: string | null) {
  const { error } = await supabase.from("ops_todos").insert({ body, due_on })
  if (error) throw error
}
/** A moved date starts over, so it can be in the morning email again. */
export async function updateTodo(old: Todo, patch: Pick<Todo, "body" | "due_on">) {
  const { error } = await supabase.from("ops_todos").update({ ...patch, ...(patch.due_on !== old.due_on ? { reminded_at: null } : {}) }).eq("id", old.id)
  if (error) throw error
}
export async function setTodoDone(id: string, done: boolean) {
  const { error } = await supabase.from("ops_todos").update({ done_at: done ? new Date().toISOString() : null }).eq("id", id)
  if (error) throw error
}
export async function deleteTodo(id: string) {
  const { error } = await supabase.from("ops_todos").delete().eq("id", id)
  if (error) throw error
}

export type Group = "now" | "next" | "later"
/** Now = due or overdue. Next = no date, or due within a week. Later = further out. */
export const todoGroup = (t: Pick<Todo, "due_on">, now = today()): Group =>
  !t.due_on ? "next" : t.due_on <= now ? "now" : t.due_on <= addDays(now, 7) ? "next" : "later"
export const doneDay = (t: Todo) => tsDay(t.done_at!)
