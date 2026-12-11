import { type Handler } from "@mastrojs/mastro";
import * as db from "../../models/todo.ts";

export const PATCH: Handler = async (req, { params }) => {
  const { done, title } = await req.json();
  const { id } = params;
  if (!id) {
    return Response.json({ error: "Not found" }, { status: 404 });
  } else {
    const updatedTodo = await db.updateTodo(id, { done, title });
    if (!updatedTodo) {
      return Response.json({ error: "Not found" }, { status: 404 });
    } else {
      // let the client know how the updated todo with all fields looks like
      return Response.json(updatedTodo);
    }
  }
};
