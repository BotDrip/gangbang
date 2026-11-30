import { io, Socket } from 'socket.io-client';

const WS_URL = import.meta.env.VITE_WS_URL || undefined;

let socket: Socket | null = null;

export function connectSocket(token: string): Socket {
  if (socket) {
    socket.disconnect();
  }
  socket = io(WS_URL as any, {
    auth: { token },
    transports: ['websocket', 'polling'],
    timeout: 45000,
    reconnection: true,
    reconnectionAttempts: 30,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 5000,
  });
  return socket;
}

export function getSocket(): Socket | null {
  return socket;
}

export function disconnectSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}
