const prefix = "/api/v1";

// Keep URL encoding, request bodies, and 后端 error translation in one place.
async function request(path, { method = "GET", query, body, format = "json" } = {}) {
  const url = new URL(prefix + path, window.location.origin);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== "" && value != null) url.searchParams.set(key, value);
  }
  const jsonBody = body != null && !(body instanceof FormData);
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        ...(jsonBody ? { "Content-Type": "application/json" } : {}),
        ...(format === "stream" ? { Accept: "text/event-stream" } : {}),
      },
      body: jsonBody ? JSON.stringify(body) : body,
    });
  } catch {
    throw new Error("无法连接后端，请检查 FastAPI 服务。");
  }
  if (!response.ok) {
    const problem = await response.json().catch(() => null);
    const message = problem?.message ?? (response.status >= 500 ? "后端服务暂不可用。" : `请求失败（HTTP ${response.status}）。`);
    throw new ApiError(message, response.status);
  }
  if (response.status === 204) return;
  if (format === "text") return response.text();
  if (format === "blob") return response.blob();
  if (format === "stream") {
    if (!response.headers.get("Content-Type")?.includes("text/event-stream") || !response.body) {
      throw new Error("后端没有返回流式响应，请确认已加载新版后端。");
    }
    return response.body;
  }
  try {
    return await response.json();
  } catch {
    throw new Error("后端未返回有效的 JSON，请检查 /api/v1 接口。");
  }
}

class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function fetchAll(path) {
  // Courses and individual conversation histories need all pages in the UI.
  const items = [];
  let page;
  do {
    page = await request(path, { query: { offset: items.length, limit: 100 } });
    items.push(...page.items);
  } while (page.items.length && items.length < page.total);
  return items;
}

async function askStream(id, body, onDelta) {
  const stream = await request(`/sessions/${id}/turns`, { method: "POST", body, format: "stream" });
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) throw new Error("回答连接在完成前关闭，请重试。");
      buffer += decoder.decode(value, { stream: true });
      const records = buffer.split(/\r?\n\r?\n/);
      buffer = records.pop();
      for (const record of records) {
        const [event, data] = record.split(/\r?\n/, 2);
        if (!event?.startsWith("event: ") || !data?.startsWith("data: ")) continue;
        const payload = JSON.parse(data.slice(6));
        if (event === "event: delta") onDelta(payload.text);
        if (event === "event: done") return payload;
        if (event === "event: error") throw new Error(payload.message);
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export const api = {
  courses: () => fetchAll("/courses"),
  createCourse: body => request("/courses", { method: "POST", body }),
  documents: query => request("/documents", { query }),
  upload: body => request("/documents", { method: "POST", body }),
  editDocument: (id, body) => request(`/documents/${id}`, { method: "PATCH", body }),
  deleteDocument: id => request(`/documents/${id}`, { method: "DELETE" }),
  content: id => request(`/documents/${id}/content`, { format: "text" }),
  download: id => request(`/documents/${id}/content`, { query: { download: true }, format: "blob" }),
  reindex: id => request(`/documents/${id}/index-jobs`, { method: "POST" }),
  sessions: query => request("/sessions", { query }),
  createSession: () => request("/sessions", { method: "POST" }),
  deleteSession: id => request(`/sessions/${id}`, { method: "DELETE" }),
  turns: id => fetchAll(`/sessions/${id}/turns`),
  ask: (id, body) => request(`/sessions/${id}/turns`, { method: "POST", body }),
  askStream,
};
