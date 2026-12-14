<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { api } from "./api.js";
import { readableExcerpt, readableText } from "./readableText.js";

const compact = new URLSearchParams(location.search).get("view") === "compact";
const pages = [
  { key: "ask", name: "智能问答", icon: "✧" },
  { key: "docs", name: "资料管理", icon: "▤" },
  { key: "courses", name: "课程分类", icon: "▦" },
  { key: "history", name: "历史会话", icon: "◷" },
];
const statusNames = { pending: "待处理", processing: "处理中", done: "已完成", failed: "失败" };
const limit = 20;
const page = ref(compact ? "ask" : "docs");
const courses = ref([]);
const documents = ref([]);
const sessions = ref([]);
const turns = ref([]);
const sessionId = ref("");
const search = ref("");
const filter = ref("");
const offset = ref(0);
const total = ref(0);
const question = ref("");
const askCourse = ref("");
const generationMode = ref("extractive");
const streamingDraft = ref(null);
const loading = ref(false);
const sending = ref(false);
const error = ref("");
const message = ref("");
const modal = ref(null);
const dialog = ref(null);
const conversation = ref(null);
const questionInput = ref(null);
const toolsMenu = ref(null);
const coursesById = computed(() => new Map(courses.value.map(course => [course.id, course.name])));
let requestVersion = 0;
let loadPending = 0;
let poll;

async function loadPage({ quiet = false } = {}) {
  // Ignore older responses after a user changes view, filter, or page.
  const current = ++requestVersion;
  const target = page.value;
  if (!quiet) {
    loading.value = true;
    error.value = "";
  }
  loadPending++;
  try {
    if (target === "history") {
      const result = await api.sessions({ limit, offset: offset.value });
      if (current !== requestVersion) return;
      sessions.value = result.items;
      total.value = result.total;
      return;
    }
    if (quiet && target === "docs") {
      const result = await api.documents({ limit, offset: offset.value, q: search.value.trim(), course_id: filter.value });
      if (current === requestVersion) {
        documents.value = result.items;
        total.value = result.total;
      }
      return;
    }
    const [newCourses, result] = await Promise.all([
      api.courses(),
      target === "docs" ? api.documents({ limit, offset: offset.value, q: search.value.trim(), course_id: filter.value }) : null,
    ]);
    if (current !== requestVersion) return;
    courses.value = newCourses;
    if (result) {
      documents.value = result.items;
      total.value = result.total;
    }
  } catch (problem) {
    if (current === requestVersion && !quiet) error.value = problem.message;
  } finally {
    loadPending--;
    if (current === requestVersion) loading.value = false;
  }
}

function navigate(target) {
  if (toolsMenu.value) toolsMenu.value.open = false;
  if (target !== page.value) {
    offset.value = 0;
    total.value = 0;
  }
  page.value = target;
  loadPage();
}

function filterDocuments() {
  offset.value = 0;
  loadPage();
}

function nextPage(delta) {
  offset.value = Math.max(0, offset.value + delta * limit);
  loadPage();
}

function openCompact(event) {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  const popup = window.open(event.currentTarget.href, "study-assistant-preview", "popup,width=420,height=640,resizable=yes");
  if (popup) {
    event.preventDefault();
    popup.focus();
  }
}

async function openModal(type, data = {}) {
  if (toolsMenu.value) toolsMenu.value.open = false;
  const entry = { type, busy: false, error: "", ...data };
  modal.value = entry;
  await nextTick();
  if (!dialog.value.open) dialog.value.showModal();
  return modal.value;
}

async function preview(id, name, document, sourceGroup = null) {
  const entry = await openModal("preview", { id, name, document, sourceGroup, content: "", busy: true });
  try {
    const content = await api.content(id);
    entry.content = /\.md$/i.test(name) ? readableText(content) : content;
  } catch (problem) {
    entry.error = problem.status === 404 ? "这份原始资料已删除或不可用。" : problem.message;
  } finally {
    entry.busy = false;
  }
}

function groupSources(sources) {
  const files = new Map();
  for (const source of sources) {
    if (!files.has(source.document_id)) {
      files.set(source.document_id, { id: source.document_id, name: source.document_name, excerpts: [] });
    }
    files.get(source.document_id).excerpts.push(source);
  }
  return [...files.values()];
}

function showExcerpts(sourceGroup) {
  openModal("excerpts", { name: sourceGroup.name, sourceGroup });
}

function displayAnswer(turn) {
  if (!turn.answer.startsWith("本地摘录模式\n") || !turn.sources.length) {
    return readableText(turn.answer);
  }
  // Clean each excerpt separately so a fence at one window's edge cannot hide another.
  return ["本地摘录模式", ...turn.sources.map(source =>
    `[${source.number}] ${readableExcerpt(source.excerpt) || "请点击来源查看原文。"}`,
  )].join("\n\n");
}

async function download(entry) {
  try {
    const url = URL.createObjectURL(await api.download(entry.id));
    const link = document.createElement("a");
    link.href = url;
    link.download = entry.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (problem) {
    entry.error = problem.message;
  }
}

function openUpload() {
  openModal("upload", { name: "", courseId: filter.value, file: null });
}

function openEdit(document) {
  openModal("edit", { document, name: document.name, courseId: document.course_id });
}

const modalTitles = {
  upload: "上传学习资料", edit: "编辑资料", course: "新建课程", preview: "查看原文",
  deleteDocument: "删除资料", deleteSession: "删除会话", reindex: "重新索引",
};

async function submitModal() {
  const entry = modal.value;
  if (!entry || entry.busy) return;
  entry.busy = true;
  entry.error = "";
  try {
    if (entry.type === "course") {
      const name = entry.name.trim();
      if (!name) throw new Error("请输入课程名称。");
      await api.createCourse({ name });
      message.value = "课程已创建";
    } else if (entry.type === "upload") {
      if (!entry.file || !/\.(md|txt)$/i.test(entry.file.name) || !entry.file.size || entry.file.size > 262144) {
        throw new Error("请选择非空的 Markdown 或 TXT 文件，大小不得超过 256 KiB。");
      }
      const data = new FormData();
      data.append("file", entry.file);
      data.append("course_id", entry.courseId);
      await api.upload(data);
      message.value = "已上传，等待建立索引";
    } else if (entry.type === "edit") {
      await api.editDocument(entry.document.id, { name: entry.name.trim(), course_id: entry.courseId });
      message.value = "资料已更新";
    } else if (entry.type === "deleteDocument") {
      await api.deleteDocument(entry.id);
      message.value = "资料已删除";
    } else if (entry.type === "deleteSession") {
      await api.deleteSession(entry.id);
      if (sessionId.value === entry.id) clearSession();
      message.value = "会话已删除";
    } else if (entry.type === "reindex") {
      await api.reindex(entry.id);
      message.value = "已提交重新索引";
    }
    if (["deleteDocument", "deleteSession"].includes(entry.type) && total.value - 1 <= offset.value) {
      offset.value = Math.max(0, offset.value - limit);
    }
    dialog.value.close();
    await loadPage();
  } catch (problem) {
    entry.error = problem.message;
  } finally {
    entry.busy = false;
  }
}

function clearSession() {
  sessionId.value = "";
  turns.value = [];
  question.value = "";
}

async function newSession() {
  clearSession();
  navigate("ask");
  await nextTick();
  questionInput.value?.focus();
}

async function openSession(id) {
  if (sending.value) return;
  sessionId.value = id;
  question.value = "";
  turns.value = [];
  navigate("ask");
  sending.value = true;
  try {
    turns.value = await api.turns(id);
  } catch (problem) {
    clearSession();
    error.value = problem.message;
  } finally {
    sending.value = false;
  }
}

async function send() {
  const text = question.value.trim();
  if (!text || sending.value) return;
  const courseId = askCourse.value || null;
  const mode = generationMode.value;
  sending.value = true;
  error.value = "";
  try {
    // Provision the server session only when the first question is sent.
    if (!sessionId.value) sessionId.value = (await api.createSession()).id;
    const payload = {
      question: text,
      course_id: courseId,
      generation_mode: mode,
    };
    if (mode === "deepseek") streamingDraft.value = { question: text, answer: "" };
    const turn = mode === "deepseek"
      ? await api.askStream(sessionId.value, payload, delta => { streamingDraft.value.answer += delta; })
      : await api.ask(sessionId.value, payload);
    turns.value.push(turn);
    question.value = "";
  } catch (problem) {
    error.value = problem.message;
  } finally {
    streamingDraft.value = null;
    sending.value = false;
  }
}

watch([() => turns.value.length, () => streamingDraft.value?.answer], async () => {
  await nextTick();
  if (conversation.value) conversation.value.scrollTop = conversation.value.scrollHeight;
});
watch(message, (value, _, onCleanup) => {
  if (!value) return;
  const timeout = setTimeout(() => { message.value = ""; }, 3000);
  onCleanup(() => clearTimeout(timeout));
});
onMounted(() => {
  loadPage();
  // Refresh active index jobs without replacing filters or the current page.
  poll = setInterval(() => {
    if (!loadPending && page.value === "docs" && documents.value.some(doc => ["pending", "processing"].includes(doc.index_status))) {
      loadPage({ quiet: true });
    }
  }, 2500);
});
onUnmounted(() => clearInterval(poll));
</script>

<template>
  <div :class="{ compact, 'ask-page': page === 'ask' }">
    <div class="shell">
      <aside>
        <div class="brand"><span class="brand-icon">▤</span><div><strong>学习助手</strong><small>课程知识库</small></div></div>
        <nav aria-label="工作台">
          <button v-for="item in pages" :key="item.key" :aria-current="page === item.key ? 'page' : undefined" @click="navigate(item.key)">
            <span>{{ item.icon }}</span>{{ item.name }}
          </button>
        </nav>
      </aside>
      <div class="workspace">
        <header>
          <span class="project">{{ compact ? "学习助手" : "基于RAG的学习智能问答系统" }}</span>
          <a v-if="!compact" class="secondary" href="?view=compact" @click="openCompact">小窗预览</a>
        </header>
        <main>
          <div v-if="error" class="api-error" role="alert">
            <span>{{ error }}</span><button class="link" @click="loadPage()">刷新数据</button>
          </div>

          <template v-if="page === 'docs'">
            <div class="heading"><h1>学习资料管理</h1><button class="primary" @click="openUpload">＋ 上传资料</button></div>
            <section class="card" aria-label="资料列表">
              <form class="toolbar" @submit.prevent="filterDocuments">
                <input v-model="search" type="search" aria-label="搜索资料名称" placeholder="搜索资料名称…">
                <select v-model="filter" aria-label="按课程筛选" @change="filterDocuments">
                  <option value="">全部课程</option>
                  <option v-for="course in courses" :key="course.id" :value="course.id">{{ course.name }}</option>
                </select>
                <button class="secondary">搜索</button>
              </form>
              <div class="table-wrap">
                <table>
                  <thead><tr><th>资料名称</th><th>课程分类</th><th>索引状态</th><th>操作</th></tr></thead>
                  <tbody>
                    <tr v-for="doc in documents" :key="doc.id">
                      <td><span class="file-tag">{{ doc.extension.toUpperCase() }}</span>{{ doc.name }}</td>
                      <td>{{ coursesById.get(doc.course_id) || "—" }}</td>
                      <td><span class="status" :class="doc.index_status"><i></i>{{ statusNames[doc.index_status] }}</span></td>
                      <td><div class="actions">
                        <button class="link" @click="preview(doc.id, doc.name, doc)">查看</button>
                        <button class="link" @click="openEdit(doc)">编辑</button>
                        <button class="link remove" @click="openModal('deleteDocument', { id: doc.id, name: doc.name })">删除</button>
                      </div></td>
                    </tr>
                    <tr v-if="!documents.length"><td colspan="4" class="empty">{{ loading ? "加载中…" : error ? "资料列表暂不可用" : "没有符合条件的资料。" }}</td></tr>
                  </tbody>
                </table>
              </div>
            </section>
          </template>

          <template v-else-if="page === 'courses'">
            <div class="heading"><h1>课程分类</h1><button class="primary" @click="openModal('course', { name: '' })">＋ 新建课程</button></div>
            <div class="course-grid">
              <button v-for="course in courses" :key="course.id" class="card course" @click="filter = course.id; search = ''; navigate('docs')">
                <strong>{{ course.name }}</strong><small>{{ course.document_count }} 份资料 · 查看资料</small>
              </button>
              <p v-if="!courses.length && !loading && !error" class="card empty">暂无课程。</p>
            </div>
          </template>

          <template v-else-if="page === 'history'">
            <div class="heading"><h1>历史会话</h1></div>
            <section class="card">
              <div v-for="session in sessions" :key="session.id" class="history-row">
                <button class="history-open" :disabled="sending" @click="openSession(session.id)">
                  <strong>{{ session.title || "新会话" }}</strong>
                  <small>{{ new Date(session.updated_at).toLocaleString('zh-CN') }} · {{ session.turn_count }} 条提问</small>
                </button>
                <button class="history-delete" :aria-label="'删除会话：' + (session.title || '新会话')" :disabled="sending" @click="openModal('deleteSession', { id: session.id, name: session.title || '新会话' })">×</button>
              </div>
              <p v-if="!sessions.length" class="empty">{{ loading ? "加载中…" : error ? "历史会话暂不可用" : "暂无历史会话。" }}</p>
            </section>
          </template>

          <section v-else class="ask-card" aria-label="问答会话">
            <div ref="conversation" class="conversation">
              <template v-for="turn in turns" :key="turn.id">
                <div class="message question">{{ turn.question }}</div>
                <div class="message">{{ displayAnswer(turn) }}</div>
                <div v-if="turn.sources.length" class="sources" role="group" aria-label="回答来源">
                  <span class="source-label">来源</span>
                  <button v-for="group in groupSources(turn.sources)" :key="group.id" class="secondary" @click="showExcerpts(group)">
                    [{{ group.excerpts.map(source => source.number).join(", ") }}] {{ group.name }}
                  </button>
                </div>
              </template>
              <template v-if="streamingDraft">
                <div class="message question">{{ streamingDraft.question }}</div>
                <div class="message" :aria-busy="true">{{ readableText(streamingDraft.answer) || "正在生成…" }}</div>
              </template>
            </div>
            <form class="composer" @submit.prevent="send">
              <textarea ref="questionInput" v-model="question" rows="2" maxlength="500" aria-label="学习问题" placeholder="输入你的学习问题…" :disabled="sending" required></textarea>
              <div class="actions">
                <details ref="toolsMenu" class="composer-menu">
                  <summary aria-label="问答工具" title="问答工具">＋</summary>
                  <div class="composer-menu-panel">
                    <button type="button" :disabled="sending" @click="newSession">新会话</button>
                    <button type="button" @click="openUpload">上传资料</button>
                    <button v-for="item in pages.slice(1)" :key="item.key" type="button" @click="navigate(item.key)">{{ item.name }}</button>
                  </div>
                </details>
                <div class="composer-options">
                  <select v-model="askCourse" aria-label="检索课程" :disabled="sending">
                    <option value="">全部课程</option>
                    <option v-for="course in courses" :key="course.id" :value="course.id">{{ course.name }}</option>
                  </select>
                  <select v-model="generationMode" aria-label="回答模式"
                    :aria-describedby="generationMode === 'deepseek' ? 'generation-note' : undefined" :disabled="sending">
                    <option value="extractive">本地摘录</option>
                    <option value="deepseek">DeepSeek 生成</option>
                  </select>
                </div>
                <button class="send-button" :disabled="sending || !question.trim()" :aria-label="sending ? '处理中' : '发送问题'" title="发送问题">{{ sending ? "…" : "↑" }}</button>
              </div>
              <p v-if="generationMode === 'deepseek'" id="generation-note" class="generation-note">
                发送后，问题和命中的片段会提交给 DeepSeek。没有命中时，会生成不带资料引用的通用回答。
              </p>
            </form>
          </section>

          <div v-if="(page === 'docs' || page === 'history') && total" class="pagination">
            <span>共 {{ total }} 条</span>
            <button class="secondary" :disabled="loading || offset === 0" @click="nextPage(-1)">上一页</button>
            <button class="secondary" :disabled="loading || offset + limit >= total" @click="nextPage(1)">下一页</button>
          </div>
        </main>
      </div>
    </div>
    <dialog ref="dialog" aria-labelledby="dialog-title" @close="modal = null" @cancel="modal?.busy && $event.preventDefault()">
      <template v-if="modal">
        <div class="dialog-heading">
          <h2 id="dialog-title">{{ modal.type === "preview" || modal.type === "excerpts" ? modal.name : modalTitles[modal.type] }}</h2>
          <button class="secondary" aria-label="关闭" :disabled="modal.busy && modal.type !== 'preview'" @click="dialog.close()">×</button>
        </div>
        <div v-if="modal.type === 'excerpts'" class="dialog-body">
          <p class="subtitle">本次回答引用了 {{ modal.sourceGroup.excerpts.length }} 个片段</p>
          <section v-for="source in modal.sourceGroup.excerpts" :key="source.number" class="citation-excerpt">
            <h3>引用 [{{ source.number }}]</h3>
            <p>{{ readableExcerpt(source.excerpt) || "该片段仅包含代码或格式标记。" }}</p>
          </section>
          <div class="actions">
            <button class="secondary" @click="preview(modal.sourceGroup.id, modal.name, undefined, modal.sourceGroup)">查看完整原文</button>
          </div>
        </div>
        <div v-else-if="modal.type === 'preview'" class="dialog-body">
          <p v-if="modal.busy">加载中…</p>
          <pre v-else-if="!modal.error">{{ modal.content }}</pre>
          <p v-if="modal.error" class="error" role="alert">{{ modal.error }}</p>
          <div v-if="modal.sourceGroup" class="actions">
            <button class="secondary" @click="showExcerpts(modal.sourceGroup)">返回引用片段</button>
          </div>
          <div v-if="!modal.busy && !modal.error" class="actions">
            <button v-if="['done', 'failed'].includes(modal.document?.index_status)" class="secondary" @click="modal.type = 'reindex'">重新索引</button>
            <button class="primary" @click="download(modal)">下载</button>
          </div>
        </div>
        <form v-else class="fields" @submit.prevent="submitModal">
          <label v-if="modal.type === 'upload'">资料文件<input type="file" accept=".md,.txt" required @change="modal.file = $event.target.files[0]"></label>
          <small v-if="modal.type === 'upload'">支持 UTF-8 Markdown / TXT，单份最多 256 KiB。</small>
          <label v-if="modal.type === 'course' || modal.type === 'edit'">
            {{ modal.type === "course" ? "课程名称" : "资料名称" }}
            <input v-model="modal.name" :maxlength="modal.type === 'course' ? 60 : 120" required>
          </label>
          <label v-if="modal.type === 'edit' || modal.type === 'upload'">课程分类
            <select v-model="modal.courseId" required>
              <option value="" disabled>选择课程</option>
              <option v-for="course in courses" :key="course.id" :value="course.id">{{ course.name }}</option>
            </select>
          </label>
          <p v-if="modal.type === 'upload' && !courses.length" class="subtitle">请先在「课程分类」中创建课程。</p>
          <p v-if="modal.type === 'deleteDocument' || modal.type === 'deleteSession'">确定删除「{{ modal.name }}」？</p>
          <p v-if="modal.type === 'reindex'">为「{{ modal.name }}」创建新的索引任务？</p>
          <p v-if="modal.error" class="error" role="alert">{{ modal.error }}</p>
          <div class="actions">
            <button class="secondary" type="button" :disabled="modal.busy" @click="dialog.close()">取消</button>
            <button :class="modal.type.startsWith('delete') ? 'danger' : 'primary'" :disabled="modal.busy || (modal.type === 'upload' && !courses.length)">{{ modal.busy ? "处理中…" : "确认" }}</button>
          </div>
        </form>
      </template>
    </dialog>
    <div id="toast" role="status">{{ message }}</div>
  </div>
</template>
