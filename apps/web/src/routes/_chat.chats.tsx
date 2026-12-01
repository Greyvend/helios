import { createFileRoute } from "@tanstack/react-router";

import { ChatsBoard } from "../helios/ChatsBoard";

export const Route = createFileRoute("/_chat/chats")({ component: ChatsBoard });
