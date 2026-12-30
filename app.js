
(() => {
  "use strict";

  const DB_NAME = "LocalVibeIndexedDBTest";
  const DB_VERSION = 1;
  const STORE_NAME = "records";

  const statusEl = document.getElementById("status");
  const form = document.getElementById("recordForm");
  const nameInput = document.getElementById("recordName");
  const amountInput = document.getElementById("recordAmount");
  const listEl = document.getElementById("recordList");
  const refreshButton = document.getElementById("refreshButton");
  const clearButton = document.getElementById("clearButton");

  let db = null;

  function setStatus(message, isError = false) {
    statusEl.textContent = message;
    statusEl.classList.toggle("error", isError);
  }

  function openDatabase() {
    return new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) {
        reject(new Error("IndexedDB is unavailable."));
        return;
      }

      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const database = request.result;

        if (!database.objectStoreNames.contains(STORE_NAME)) {
          const store = database.createObjectStore(STORE_NAME, {
            keyPath: "id",
            autoIncrement: true
          });

          store.createIndex("createdAt", "createdAt", {
            unique: false
          });
        }
      };

      request.onsuccess = () => resolve(request.result);

      request.onerror = () => {
        reject(request.error || new Error("Database opening failed."));
      };

      request.onblocked = () => {
        setStatus("Database upgrade blocked.", true);
      };
    });
  }

  function addRecord(record) {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readwrite");
      const request = transaction.objectStore(STORE_NAME).add(record);

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function getAllRecords() {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readonly");
      const request = transaction.objectStore(STORE_NAME).getAll();

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function deleteRecord(id) {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readwrite");
      const request = transaction.objectStore(STORE_NAME).delete(id);

      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  function clearRecords() {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, "readwrite");
      const request = transaction.objectStore(STORE_NAME).clear();

      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
    });
  }

  function formatBHD(fils) {
    return "BHD " + (fils / 1000).toFixed(3);
  }

  async function renderRecords() {
    const records = await getAllRecords();

    records.sort((a, b) => b.createdAt - a.createdAt);
    listEl.replaceChildren();

    if (records.length === 0) {
      const empty = document.createElement("li");
      empty.className = "empty";
      empty.textContent = "No records yet. Add one above.";
      listEl.appendChild(empty);
      return;
    }

    for (const record of records) {
      const item = document.createElement("li");

      const details = document.createElement("div");
      details.className = "entry";

      const title = document.createElement("strong");
      title.textContent = record.description;

      const meta = document.createElement("small");
      meta.textContent =
        formatBHD(record.amountFils) +
        " · " +
        new Date(record.createdAt).toLocaleString();

      details.append(title, meta);

      const removeButton = document.createElement("button");
      removeButton.type = "button";
      removeButton.className = "danger";
      removeButton.textContent = "Delete";

      removeButton.addEventListener("click", async () => {
        try {
          await deleteRecord(record.id);
          await renderRecords();
          setStatus("Record deleted successfully.");
        } catch (error) {
          setStatus("Delete failed: " + error.message, true);
        }
      });

      item.append(details, removeButton);
      listEl.appendChild(item);
    }
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const description = nameInput.value.trim();
    const amount = Number(amountInput.value);

    if (!description || !Number.isFinite(amount) || amount <= 0) {
      setStatus("Enter a valid description and amount.", true);
      return;
    }

    // Store BHD as integer fils to avoid floating-point errors.
    const amountFils = Math.round(amount * 1000);

    try {
      await addRecord({
        description,
        amountFils,
        createdAt: Date.now()
      });

      form.reset();
      await renderRecords();

      setStatus(
        "Saved successfully! Reopen the page to test persistence."
      );

      nameInput.focus();
    } catch (error) {
      setStatus("Save failed: " + error.message, true);
    }
  });

  refreshButton.addEventListener("click", async () => {
    try {
      await renderRecords();
      setStatus("List refreshed from IndexedDB.");
    } catch (error) {
      setStatus("Refresh failed: " + error.message, true);
    }
  });

  clearButton.addEventListener("click", async () => {
    if (!confirm("Delete all test records?")) return;

    try {
      await clearRecords();
      await renderRecords();
      setStatus("All test records deleted.");
    } catch (error) {
      setStatus("Could not clear records: " + error.message, true);
    }
  });

  async function start() {
    try {
      db = await openDatabase();
      await renderRecords();

      setStatus(
        "Connected! IndexedDB is available in this browser context."
      );

      db.onversionchange = () => {
        db.close();
        setStatus("Database changed. Reload this page.", true);
      };

    } catch (error) {
      setStatus("IndexedDB unavailable: " + error.message, true);
    }
  }

  start();
})();
