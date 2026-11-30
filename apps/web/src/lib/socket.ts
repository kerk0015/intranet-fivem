'use client';
import { io, type Socket } from 'socket.io-client';

let socket: Socket | null = null;

/** Conexión Socket.IO autenticada con la cookie de sesión (mismo origen). */
export function getSocket(): Socket {
  socket ??= io({ path: '/socket.io', withCredentials: true, transports: ['websocket', 'polling'], reconnectionDelayMax: 10_000 });
  return socket;
}

export function closeSocket() {
  socket?.disconnect();
  socket = null;
}
