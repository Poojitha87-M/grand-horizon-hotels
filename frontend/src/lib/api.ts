import type {
  AdminOverview,
  AdminProfile,
  AgentStatus,
  AvailabilityResponse,
  ChatResponse,
  EscalationTicket,
  Facility,
  GuestServiceRequest,
  HotelProfile,
  Reservation,
  Restaurant,
  Room,
  RoomBlock,
} from "../types";

const rawApiBase = (import.meta.env.VITE_API_BASE_URL || "").trim().replace(/\/+$/, "");
const API_BASE = rawApiBase || "/api/v1";

export class ApiClientError extends Error {
  code: string;
  status: number;
  details: Record<string, unknown>;

  constructor(message: string, status: number, code = "api_error", details: Record<string, unknown> = {}) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function authHeader(token?: string | null): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init.headers || {}),
      },
    });
  } catch {
    throw new ApiClientError(
      "Unable to reach the Grand Horizon server right now. Please check your connection and try again.",
      0,
      "network_error"
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  let payload: unknown = {};
  let parsedJson = false;
  if (text) {
    try {
      payload = JSON.parse(text);
      parsedJson = true;
    } catch {
      payload = {};
    }
  }

  if (!response.ok) {
    const errRecord = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
    const errObj = (errRecord.error || {}) as { code?: string; message?: string; details?: Record<string, unknown> };
    const message =
      errObj.message ||
      (typeof errRecord.detail === "string" ? errRecord.detail : `Request failed with status ${response.status}`);
    throw new ApiClientError(message, response.status, errObj.code || "http_error", errObj.details || {});
  }

  if (text && (!parsedJson || contentType.includes("text/html"))) {
    throw new ApiClientError(
      "The server returned an unexpected non-JSON response. Please verify VITE_API_BASE_URL points to the deployed backend /api/v1 URL.",
      response.status,
      "invalid_response"
    );
  }

  return payload as T;
}

export const api = {
  getHotelProfile: () => request<HotelProfile>("/hotel/profile"),
  getAgentStatus: () => request<AgentStatus>("/chat/status"),
  sendChat: (body: { message: string; conversation_id: string; input_mode: "voice" | "text" }) =>
    request<ChatResponse>("/chat", { method: "POST", body: JSON.stringify(body) }),
  getChatHistory: (conversationId: string) =>
    request<Array<{ id: number; role: "guest" | "assistant"; content: string; input_mode: "voice" | "text"; metadata: Record<string, unknown>; created_at: string }>>(
      `/chat/${encodeURIComponent(conversationId)}/history`
    ),

  listRooms: () => request<Room[]>("/rooms"),
  checkAvailability: (params: { check_in: string; check_out: string; guests: number; room_slug?: string }) => {
    const qs = new URLSearchParams({
      check_in: params.check_in,
      check_out: params.check_out,
      guests: String(params.guests),
    });
    if (params.room_slug) qs.set("room_slug", params.room_slug);
    return request<AvailabilityResponse>(`/rooms/availability?${qs.toString()}`);
  },

  listFacilities: () => request<Facility[]>("/facilities"),
  listRestaurants: () => request<Restaurant[]>("/facilities/restaurants"),

  createReservation: (body: {
    room_slug: string;
    guest_name: string;
    guest_email: string;
    guest_phone?: string;
    check_in: string;
    check_out: string;
    num_guests: number;
    special_requests?: string;
    source?: "web_form" | "voice_agent";
  }) => request<Reservation>("/reservations", { method: "POST", body: JSON.stringify(body) }),

  lookupReservation: (code: string, email?: string) => {
    const qs = email ? `?email=${encodeURIComponent(email)}` : "";
    return request<Reservation>(`/reservations/${encodeURIComponent(code)}${qs}`);
  },

  createGuestService: (body: {
    room_number: string;
    guest_name: string;
    category: GuestServiceRequest["category"];
    details: string;
    priority: GuestServiceRequest["priority"];
  }) => request<GuestServiceRequest>("/services", { method: "POST", body: JSON.stringify(body) }),

  createEscalation: (body: { guest_name: string; guest_contact?: string; reason: string; summary: string; conversation_id?: string }) =>
    request<EscalationTicket>("/services/escalations", { method: "POST", body: JSON.stringify(body) }),

  // Auth & Admin
  login: (email: string, password: string) =>
    request<{ access_token: string; expires_in: number; admin: AdminProfile }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  getMe: (token: string) => request<AdminProfile>("/auth/me", { headers: authHeader(token) }),

  adminOverview: (token: string) => request<AdminOverview>("/admin/overview", { headers: authHeader(token) }),
  adminRooms: (token: string) => request<Room[]>("/admin/rooms", { headers: authHeader(token) }),
  adminUpdateRoom: (token: string, roomId: number, body: Partial<{ base_rate_cents: number; total_units: number; max_guests: number; is_active: boolean; short_summary: string }>) =>
    request<Room>(`/admin/rooms/${roomId}`, { method: "PATCH", headers: authHeader(token), body: JSON.stringify(body) }),
  adminBlocks: (token: string) => request<RoomBlock[]>("/admin/rooms/blocks", { headers: authHeader(token) }),
  adminUpsertBlock: (
    token: string,
    roomId: number,
    body: { date: string; blocked_units: number; override_rate_cents: number | null; note: string }
  ) =>
    request<RoomBlock>(`/admin/rooms/${roomId}/blocks`, {
      method: "PUT",
      headers: authHeader(token),
      body: JSON.stringify(body),
    }),
  adminDeleteBlock: (token: string, blockId: number) =>
    request<void>(`/admin/rooms/blocks/${blockId}`, { method: "DELETE", headers: authHeader(token) }),

  adminReservations: (token: string) => request<Reservation[]>("/admin/reservations", { headers: authHeader(token) }),
  adminUpdateReservation: (token: string, reservationId: number, status: Reservation["status"]) =>
    request<Reservation>(`/admin/reservations/${reservationId}`, {
      method: "PATCH",
      headers: authHeader(token),
      body: JSON.stringify({ status }),
    }),

  adminServices: (token: string) => request<GuestServiceRequest[]>("/admin/services", { headers: authHeader(token) }),
  adminUpdateService: (
    token: string,
    requestId: number,
    body: { status: GuestServiceRequest["status"]; priority?: GuestServiceRequest["priority"] }
  ) =>
    request<GuestServiceRequest>(`/admin/services/${requestId}`, {
      method: "PATCH",
      headers: authHeader(token),
      body: JSON.stringify(body),
    }),

  adminEscalations: (token: string) => request<EscalationTicket[]>("/admin/escalations", { headers: authHeader(token) }),
  adminUpdateEscalation: (
    token: string,
    escalationId: number,
    body: { status: EscalationTicket["status"]; assigned_to?: string }
  ) =>
    request<EscalationTicket>(`/admin/escalations/${escalationId}`, {
      method: "PATCH",
      headers: authHeader(token),
      body: JSON.stringify(body),
    }),

  adminFacilities: (token: string) => request<Facility[]>("/admin/facilities", { headers: authHeader(token) }),
  adminUpdateFacility: (
    token: string,
    facilityId: number,
    body: Partial<{ name: string; hours: string; location: string; access_policy: string; description: string; is_active: boolean }>
  ) =>
    request<Facility>(`/admin/facilities/${facilityId}`, {
      method: "PATCH",
      headers: authHeader(token),
      body: JSON.stringify(body),
    }),
  adminCreateFacility: (
    token: string,
    body: { slug: string; name: string; category: string; description: string; location: string; hours: string; access_policy: string; reservation_required: boolean }
  ) =>
    request<Facility>("/admin/facilities", {
      method: "POST",
      headers: authHeader(token),
      body: JSON.stringify(body),
    }),
};
