const ADMIN_PIN = "7654"; // <-- Замени на свой фиксированный ПИН-код
const DB_NAME = "CookbookByOlaDB";
const DB_VERSION = 1;
const STORE_NAME = "recipes";

let db = null;
let allRecipes = [];
let isAdmin = false;
let activeCategory = "Все";
let activeHashtag = "";
let searchQuery = "";
let currentPhotoData = "";
let editorSelectedTags = new Set();

// --- IndexedDB ---
function initDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (e) => {
      const database = e.target.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = (e) => {
      db = e.target.result;
      resolve(db);
    };
    request.onerror = (e) => reject(e.target.error);
  });
}

function getAllRecipes() {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

function saveRecipeToDB(recipe) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(recipe);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function deleteRecipeFromDB(id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

// --- Сжатие фото перед сохранением ---
function compressImage(file, maxWidth = 900, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        let width = img.width;
        let height = img.height;
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = reject;
      img.src = event.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// --- Утилиты ---
function normalizeHashtag(raw) {
  const cleaned = raw.trim().toLowerCase().replace(/^#+/, "");
  return cleaned ? `#${cleaned}` : "";
}

function normalizeHashtags(raw) {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : raw.split(/[\s,]+/);
  return [...new Set(items.map(normalizeHashtag).filter(Boolean))];
}

function getAllUniqueTags() {
  const tagsSet = new Set();
  allRecipes.forEach((r) => (r.hashtags || []).forEach((t) => tagsSet.add(t)));
  return [...tagsSet].sort();
}

function escapeHTML(str = "") {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// --- Отрисовка фильтров и списка ---
function renderFilters() {
  const categories = ["Все", ...new Set(allRecipes.map((r) => r.category).filter(Boolean))];
  const catBar = document.getElementById("categories-bar");
  catBar.innerHTML = categories
    .map(
      (cat) =>
        `<button class="chip ${activeCategory === cat ? "active" : ""}" data-cat="${escapeHTML(cat)}">${escapeHTML(cat)}</button>`
    )
    .join("");

  const datalist = document.getElementById("category-suggestions");
  datalist.innerHTML = categories
    .filter((c) => c !== "Все")
    .map((c) => `<option value="${escapeHTML(c)}">`)
    .join("");

  const tags = getAllUniqueTags();
  const tagBar = document.getElementById("hashtags-bar");
  tagBar.innerHTML = tags
    .map(
      (tag) =>
        `<button class="chip tag ${activeHashtag === tag ? "active" : ""}" data-tag="${escapeHTML(tag)}">${escapeHTML(tag)}</button>`
    )
    .join("");
}

function renderRecipes() {
  const grid = document.getElementById("recipes-grid");
  const empty = document.getElementById("empty-state");
  const info = document.getElementById("results-info");

  const q = searchQuery.trim().toLowerCase();

  const filtered = allRecipes
    .filter((r) => {
      if (activeCategory !== "Все" && r.category !== activeCategory) return false;
      if (activeHashtag && !(r.hashtags || []).includes(activeHashtag)) return false;
      if (q && !r.title.toLowerCase().includes(q)) return false;
      return true;
    })
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));

  if (allRecipes.length === 0) {
    grid.innerHTML = "";
    info.textContent = "";
    empty.classList.remove("hidden");
    return;
  }

  empty.classList.add("hidden");
  info.textContent = `Найдено рецептов: ${filtered.length}`;

  if (filtered.length === 0) {
    grid.innerHTML = `<p style="grid-column:1/-1;color:var(--muted);text-align:center;padding:24px;">По выбранным фильтрам ничего не найдено.</p>`;
    return;
  }

  grid.innerHTML = filtered
    .map((r) => {
      const imgHtml = r.photo
        ? `<img src="${escapeHTML(r.photo)}" alt="${escapeHTML(r.title)}" loading="lazy" />`
        : `<span>🍽️</span>`;
      const tagsHtml = (r.hashtags || [])
        .slice(0, 3)
        .map((t) => `<span>${escapeHTML(t)}</span>`)
        .join(" ");

      return `
        <article class="recipe-card" data-id="${escapeHTML(r.id)}">
          <div class="card-img-wrap">${imgHtml}</div>
          <div class="card-body">
            ${r.category ? `<div class="card-cat">${escapeHTML(r.category)}</div>` : ""}
            <h3 class="card-title">${escapeHTML(r.title)}</h3>
            <div class="card-tags">${tagsHtml}</div>
          </div>
        </article>
      `;
    })
    .join("");
}

async function refreshUI() {
  allRecipes = await getAllRecipes();
  renderFilters();
  renderRecipes();
}

// --- Полноэкранный просмотр ---
function openRecipeView(id) {
  const recipe = allRecipes.find((r) => r.id === id);
  if (!recipe) return;

  const modal = document.getElementById("recipe-modal");
  const body = document.getElementById("recipe-view-body");
  const adminActions = document.getElementById("view-admin-actions");

  adminActions.classList.toggle("hidden", !isAdmin);
  adminActions.dataset.id = id;

  const ingredientsHtml = (recipe.ingredients || []).length
    ? `<ul class="ingredients-list">${recipe.ingredients.map((i) => `<li>${escapeHTML(i)}</li>`).join("")}</ul>`
    : `<p style="color:var(--muted);margin:0;">Не указаны</p>`;

  const stepsHtml = (recipe.steps || []).length
    ? `<ol class="steps-list">${recipe.steps
        .map(
          (s, idx) => `
          <li class="step-item" onclick="this.classList.toggle('done')">
            <span class="step-num">${idx + 1}</span>
            <span class="step-text">${escapeHTML(s)}</span>
          </li>`
        )
        .join("")}</ol>`
    : `<p style="color:var(--muted);margin:0;">Не указаны</p>`;

  const tagsHtml = (recipe.hashtags || [])
    .map((t) => `<span class="chip tag">${escapeHTML(t)}</span>`)
    .join("");

  body.innerHTML = `
    ${recipe.photo ? `<img class="view-hero-img" src="${escapeHTML(recipe.photo)}" alt="${escapeHTML(recipe.title)}" />` : ""}
    <div class="view-content">
      ${recipe.category ? `<span class="view-category">${escapeHTML(recipe.category)}</span>` : ""}
      <h1 class="view-title">${escapeHTML(recipe.title)}</h1>
      ${tagsHtml ? `<div class="view-tags">${tagsHtml}</div>` : ""}

      <section class="view-section">
        <h2>Ингредиенты</h2>
        ${ingredientsHtml}
      </section>

      <section class="view-section">
        <h2>Приготовление <small style="font-weight:400;color:var(--muted);font-size:12px;">(нажми на шаг, чтобы отметить)</small></h2>
        ${stepsHtml}
      </section>

      ${
        recipe.sourceUrl
          ? `<section class="view-section">
              <h2>Оригинальный источник</h2>
              <a class="source-link" href="${escapeHTML(recipe.sourceUrl)}" target="_blank" rel="noopener noreferrer">
                Открыть оригинал рецепта ↗
              </a>
            </section>`
          : ""
      }
    </div>
  `;

  modal.classList.remove("hidden");
  modal.scrollTop = 0;
}

// --- Выбор и создание хештегов в редакторе ---
function renderEditorTags() {
  const pool = document.getElementById("editor-existing-tags");
  const allKnown = new Set([...getAllUniqueTags(), ...editorSelectedTags]);

  if (allKnown.size === 0) {
    pool.innerHTML = `<span style="font-size:12px;color:var(--muted);font-weight:400;">Хештегов пока нет — создай первый ниже</span>`;
    return;
  }

  pool.innerHTML = [...allKnown]
    .sort()
    .map((tag) => {
      const active = editorSelectedTags.has(tag);
      return `<button type="button" class="chip tag ${active ? "active" : ""}" data-editor-tag="${escapeHTML(tag)}">${escapeHTML(tag)}</button>`;
    })
    .join("");
}

function addNewTagFromInput() {
  const input = document.getElementById("field-new-tag");
  const parts = input.value.split(/[\s,]+/).map(normalizeHashtag).filter(Boolean);
  if (parts.length === 0) return;
  parts.forEach((tag) => editorSelectedTags.add(tag));
  input.value = "";
  renderEditorTags();
}

// --- Редактор рецепта ---
function openEditor(recipe = null) {
  if (!isAdmin) return;
  const modal = document.getElementById("editor-modal");
  document.getElementById("editor-title").textContent = recipe ? "Редактировать рецепт" : "Новый рецепт";

  document.getElementById("field-id").value = recipe ? recipe.id : "";
  document.getElementById("field-title").value = recipe ? recipe.title : "";
  document.getElementById("field-category").value = recipe ? recipe.category || "" : "";
  document.getElementById("field-new-tag").value = "";
  document.getElementById("field-ingredients").value = recipe ? (recipe.ingredients || []).join("\n") : "";
  document.getElementById("field-steps").value = recipe ? (recipe.steps || []).join("\n") : "";
  document.getElementById("field-source").value = recipe ? recipe.sourceUrl || "" : "";

  editorSelectedTags = new Set(recipe ? recipe.hashtags || [] : []);
  renderEditorTags();

  currentPhotoData = recipe ? recipe.photo || "" : "";
  document.getElementById("field-photo-url").value =
    currentPhotoData.startsWith("http") ? currentPhotoData : "";
  document.getElementById("field-photo-file").value = "";

  updatePhotoPreview(currentPhotoData);

  modal.classList.remove("hidden");
  modal.scrollTop = 0;
}

function updatePhotoPreview(src) {
  const wrap = document.getElementById("photo-preview-wrap");
  const preview = document.getElementById("photo-preview");
  if (src) {
    preview.src = src;
    wrap.classList.remove("hidden");
  } else {
    preview.src = "";
    wrap.classList.add("hidden");
  }
}

async function handleSaveRecipe() {
  const title = document.getElementById("field-title").value.trim();
  if (!title) {
    alert("Укажи название рецепта");
    return;
  }

  // Если пользователь ввёл хештег в поле, но забыл нажать "+ Добавить"
  addNewTagFromInput();

  const urlInput = document.getElementById("field-photo-url").value.trim();
  const finalPhoto = urlInput || currentPhotoData;

  const id = document.getElementById("field-id").value || `rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const recipe = {
    id,
    title,
    photo: finalPhoto,
    category: document.getElementById("field-category").value.trim(),
    hashtags: [...editorSelectedTags],
    ingredients: document
      .getElementById("field-ingredients")
      .value.split("\n")
      .map((s) => s.trim())
      .filter(Boolean),
    steps: document
      .getElementById("field-steps")
      .value.split("\n")
      .map((s) => s.trim())
      .filter(Boolean),
    sourceUrl: document.getElementById("field-source").value.trim(),
    updatedAt: Date.now()
  };

  await saveRecipeToDB(recipe);
  document.getElementById("editor-modal").classList.add("hidden");
  await refreshUI();

  if (!document.getElementById("recipe-modal").classList.contains("hidden")) {
    openRecipeView(id);
  }
}

// --- Импорт из Blogger XML ---
async function importFromBloggerXML(file) {
  const text = await file.text();
  const parser = new DOMParser();
  const xmlDoc = parser.parseFromString(text, "text/xml");
  const entries = Array.from(xmlDoc.getElementsByTagName("entry"));

  let importedCount = 0;

  for (const entry of entries) {
    const categories = Array.from(entry.getElementsByTagName("category"));
    const isPost = categories.some((c) => (c.getAttribute("term") || "").includes("#post"));
    if (!isPost) continue;

    const titleEl = entry.getElementsByTagName("title")[0];
    const title = titleEl ? titleEl.textContent.trim() : "Без названия";

    const labels = categories
      .filter((c) => (c.getAttribute("scheme") || "").includes("blogger.com"))
      .map((c) => c.getAttribute("term"))
      .filter(Boolean);

    const category = labels[0] || "Из блога";
    const hashtags = normalizeHashtags(labels);

    const links = Array.from(entry.getElementsByTagName("link"));
    const altLink = links.find((l) => l.getAttribute("rel") === "alternate");
    const sourceUrl = altLink ? altLink.getAttribute("href") : "";

    const contentEl = entry.getElementsByTagName("content")[0];
    const htmlStr = contentEl ? contentEl.textContent : "";
    const tempDiv = document.createElement("div");
    tempDiv.innerHTML = htmlStr;

    const firstImg = tempDiv.querySelector("img");
    const photo = firstImg ? firstImg.getAttribute("src") || "" : "";

    const rawLines = tempDiv.innerText
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);

    const recipe = {
      id: `blogger_${Date.now()}_${importedCount}`,
      title,
      photo,
      category,
      hashtags,
      ingredients: [],
      steps: rawLines,
      sourceUrl,
      updatedAt: Date.now() + importedCount
    };

    await saveRecipeToDB(recipe);
    importedCount++;
  }

  await refreshUI();
  alert(`Импортировано рецептов из Blogger: ${importedCount}`);
}

// --- Авторизация по ПИН-коду ---
function setAdminMode(enabled) {
  isAdmin = enabled;
  document.getElementById("btn-admin-toggle").classList.toggle("hidden", enabled);
  document.getElementById("btn-exit-admin-top").classList.toggle("hidden", !enabled);
  document.getElementById("admin-panel").classList.toggle("hidden", !enabled);
  document.getElementById("view-admin-actions").classList.toggle("hidden", !enabled);

  if (!enabled) {
    document.getElementById("editor-modal").classList.add("hidden");
  }
}

// --- Инициализация событий ---
document.addEventListener("DOMContentLoaded", async () => {
  await initDB();
  await refreshUI();

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  // Поиск
  const searchInput = document.getElementById("search-input");
  const clearBtn = document.getElementById("btn-clear-search");
  searchInput.addEventListener("input", (e) => {
    searchQuery = e.target.value;
    clearBtn.classList.toggle("hidden", !searchQuery);
    renderRecipes();
  });
  clearBtn.addEventListener("click", () => {
    searchQuery = "";
    searchInput.value = "";
    clearBtn.classList.add("hidden");
    renderRecipes();
  });

  // Клик по категориям
  document.getElementById("categories-bar").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-cat]");
    if (!btn) return;
    activeCategory = btn.dataset.cat;
    renderFilters();
    renderRecipes();
  });

  // Клик по хештегам на главной
  document.getElementById("hashtags-bar").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-tag]");
    if (!btn) return;
    const tag = btn.dataset.tag;
    activeHashtag = activeHashtag === tag ? "" : tag;
    renderFilters();
    renderRecipes();
  });

  // Открытие карточки рецепта
  document.getElementById("recipes-grid").addEventListener("click", (e) => {
    const card = e.target.closest(".recipe-card");
    if (card) openRecipeView(card.dataset.id);
  });

  // Закрытие полноэкранного просмотра
  document.getElementById("btn-close-view").addEventListener("click", () => {
    document.getElementById("recipe-modal").classList.add("hidden");
  });

  // Кнопка замка / ПИН-код / выход из режима редактирования
  const pinModal = document.getElementById("pin-modal");
  const pinInput = document.getElementById("pin-input");
  const pinError = document.getElementById("pin-error");

  document.getElementById("btn-admin-toggle").addEventListener("click", () => {
    pinInput.value = "";
    pinError.classList.add("hidden");
    pinModal.classList.remove("hidden");
    setTimeout(() => pinInput.focus(), 50);
  });

  document.getElementById("btn-exit-admin-top").addEventListener("click", () => setAdminMode(false));
  document.getElementById("btn-lock-admin").addEventListener("click", () => setAdminMode(false));
  document.getElementById("btn-pin-cancel").addEventListener("click", () => pinModal.classList.add("hidden"));

  const checkPin = () => {
    if (pinInput.value === ADMIN_PIN) {
      pinModal.classList.add("hidden");
      setAdminMode(true);
    } else {
      pinError.classList.remove("hidden");
      pinInput.value = "";
      pinInput.focus();
    }
  };

  document.getElementById("btn-pin-submit").addEventListener("click", checkPin);
  pinInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") checkPin();
  });

  // Добавление / редактирование / удаление
  document.getElementById("btn-add-recipe").addEventListener("click", () => openEditor(null));
  document.getElementById("btn-close-editor").addEventListener("click", () => {
    document.getElementById("editor-modal").classList.add("hidden");
  });
  document.getElementById("btn-save-recipe").addEventListener("click", handleSaveRecipe);

  document.getElementById("btn-edit-recipe").addEventListener("click", () => {
    const id = document.getElementById("view-admin-actions").dataset.id;
    const recipe = allRecipes.find((r) => r.id === id);
    if (recipe) openEditor(recipe);
  });

  document.getElementById("btn-delete-recipe").addEventListener("click", async () => {
    const id = document.getElementById("view-admin-actions").dataset.id;
    if (!confirm("Удалить этот рецепт безвозвратно?")) return;
    await deleteRecipeFromDB(id);
    document.getElementById("recipe-modal").classList.add("hidden");
    await refreshUI();
  });

  // Выбор / создание хештегов в редакторе
  document.getElementById("editor-existing-tags").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-editor-tag]");
    if (!btn) return;
    const tag = btn.dataset.editorTag;
    if (editorSelectedTags.has(tag)) {
      editorSelectedTags.delete(tag);
    } else {
      editorSelectedTags.add(tag);
    }
    renderEditorTags();
  });

  document.getElementById("btn-add-tag").addEventListener("click", addNewTagFromInput);
  document.getElementById("field-new-tag").addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      addNewTagFromInput();
    }
  });

  // Загрузка / удаление фото с телефона
  document.getElementById("field-photo-file").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    currentPhotoData = await compressImage(file);
    document.getElementById("field-photo-url").value = "";
    updatePhotoPreview(currentPhotoData);
  });

  document.getElementById("field-photo-url").addEventListener("input", (e) => {
    const val = e.target.value.trim();
    if (val) {
      updatePhotoPreview(val);
    } else {
      updatePhotoPreview(currentPhotoData);
    }
  });

  document.getElementById("btn-remove-photo").addEventListener("click", () => {
    currentPhotoData = "";
    document.getElementById("field-photo-url").value = "";
    document.getElementById("field-photo-file").value = "";
    updatePhotoPreview("");
  });

  // Импорт XML из Blogger
  document.getElementById("import-xml-input").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    await importFromBloggerXML(file);
    e.target.value = "";
  });

  // Экспорт в JSON
  document.getElementById("btn-export-json").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(allRecipes, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cookbook-by-ola-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  });

  // Восстановление из JSON
  document.getElementById("import-json-input").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const list = JSON.parse(await file.text());
    for (const item of list) {
      if (item && item.id && item.title) {
        await saveRecipeToDB(item);
      }
    }
    await refreshUI();
    e.target.value = "";
    alert("База рецептов восстановлена!");
  });
});
