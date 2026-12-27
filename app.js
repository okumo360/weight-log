'use strict';

// 保存に使うキー(この1つだけ。中身は記録の配列を JSON にしたもの)
const STORAGE_KEY = 'healthRecords';
const CONDITION_LABELS = { 5: 'とても良い', 4: '良い', 3: '普通', 2: '悪い', 1: 'とても悪い' };
const WEIGHT_MIN = 20;
const WEIGHT_MAX = 300;
const APP_NAME = '体重・体調記録';  // 書き出しファイルの目印
const FORMAT_VERSION = 1;          // 書き出しファイルの形式の番号

// 画面の部品を取り出しておく
const byId = (id) => document.getElementById(id);
const form = byId('record-form');
const dateInput = byId('date');
const weightInput = byId('weight');
const memoInput = byId('memo');
const importFile = byId('import-file');
const saveButton = byId('save-button');
const cancelButton = byId('cancel-button');

let editingDate = null;     // 修正中の記録の日付(新規入力中は null)
let defaultDate = '';       // 日付欄に自動で入れた値
let dataIsBroken = false;   // 保存データが読めなかったかどうか

// ---------- 保存と読み込み ----------

function loadRecords() {
  dataIsBroken = false;
  let records = [];
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    if (text !== null) {
      const data = JSON.parse(text);
      if (!Array.isArray(data)) throw new Error('配列ではありません');
      // 形がおかしい項目は読み飛ばす
      records = data.filter((r) =>
        r && typeof r.date === 'string' && typeof r.weight === 'number' && CONDITION_LABELS[r.condition]);
      if (records.length !== data.length) dataIsBroken = true;
    }
  } catch (error) {
    dataIsBroken = true; // 壊れていても、アプリは止めない
  }
  // 新しい日付が上
  return records.sort((a, b) => b.date.localeCompare(a.date));
}

// 保存できたら true
function saveRecords(records) {
  // 読めないデータがあるときは、消してよいか先に確認する
  if (dataIsBroken && !confirm('以前の保存データの一部が読めません。上書きすると元に戻せません。続けますか?')) {
    return false;
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
    return true;
  } catch (error) {
    byId('save-error').textContent = '保存できませんでした。ブラウザの設定や空き容量を確認してください。';
    return false;
  }
}

// ---------- 入力値の扱い ----------

// 端末の時計での今日を "2026-01-31" の形にする
function today() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// 体重の文字を数値にする。使えない値なら { error: 注意文 } を返す
function parseWeight(text) {
  const normalized = text
    .trim()
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)) // 全角数字 → 半角
    .replace(/[,，．、。]/g, '.'); // いろいろな区切りを小数点にそろえる

  if (normalized === '') return { error: '体重を入力してください。' };
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(normalized)) return { error: '体重は数字で入力してください(例: 68.4)。' };

  const value = Math.round(Number(normalized) * 10 + 1e-9) / 10; // 小数第1位に丸める
  if (value < WEIGHT_MIN || value > WEIGHT_MAX) {
    return { error: `体重は ${WEIGHT_MIN}〜${WEIGHT_MAX} kg の範囲で入力してください。` };
  }
  return { value };
}

function formatDate(date) {
  const [y, m, d] = date.split('-').map(Number);
  const week = '日月火水木金土'[new Date(y, m - 1, d).getDay()];
  return `${y}年${m}月${d}日(${week})`;
}

// ---------- 画面の表示 ----------

function clearErrors() {
  for (const id of ['date-error', 'weight-error', 'save-error', 'status']) byId(id).textContent = '';
  dateInput.removeAttribute('aria-invalid');
  weightInput.removeAttribute('aria-invalid');
}

function showFieldError(input, message) {
  byId(`${input.id}-error`).textContent = message;
  input.setAttribute('aria-invalid', 'true');
  input.focus();
}

// フォームを新規入力の状態に戻す
function resetForm() {
  editingDate = null;
  clearErrors();
  form.reset(); // 体調は「普通」に戻る
  defaultDate = today();
  dateInput.value = defaultDate;
  byId('form-title').textContent = '今日の記録';
  saveButton.textContent = '保存';
  cancelButton.hidden = true;
  form.classList.remove('editing');
}

// 要素を1つ作る。文字は textContent で入れる(HTML として解釈させない)
function element(tag, className, text) {
  const el = document.createElement(tag);
  el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function renderList() {
  const records = loadRecords();
  const list = byId('record-list');
  list.textContent = '';
  byId('empty-message').hidden = records.length > 0;
  byId('load-error').textContent = dataIsBroken ? '保存データの一部を読み込めませんでした。' : '';

  for (const record of records) {
    const item = element('li', '');
    const main = element('div', 'record-main');
    main.append(
      element('span', 'record-weight', `${record.weight.toFixed(1)} kg`),
      element('span', 'record-condition', `体調: ${CONDITION_LABELS[record.condition]}`));
    item.append(element('div', 'record-date', formatDate(record.date)), main);
    if (record.memo) item.append(element('p', 'record-memo', record.memo));

    const actions = element('div', 'record-actions');
    const editButton = element('button', 'secondary edit', '修正');
    const deleteButton = element('button', 'secondary delete', '削除');
    editButton.type = deleteButton.type = 'button';
    editButton.addEventListener('click', () => startEdit(record));
    deleteButton.addEventListener('click', () => deleteRecord(record.date));
    actions.append(editButton, deleteButton);
    item.append(actions);
    list.append(item);
  }
}

// ---------- 操作 ----------

function startEdit(record) {
  resetForm();
  editingDate = record.date;
  dateInput.value = record.date;
  weightInput.value = record.weight.toFixed(1);
  form.elements.condition.value = String(record.condition);
  memoInput.value = record.memo || '';
  byId('form-title').textContent = '記録の修正';
  saveButton.textContent = '更新';
  cancelButton.hidden = false;
  form.classList.add('editing');
  form.scrollIntoView({ block: 'start' });
}

function deleteRecord(date) {
  if (!confirm(`${formatDate(date)} の記録を削除しますか?`)) return;
  clearErrors();
  const records = loadRecords().filter((r) => r.date !== date);
  if (!saveRecords(records)) return;
  if (editingDate === date) resetForm();
  renderList();
  byId('status').textContent = '削除しました。';
}

form.addEventListener('submit', (event) => {
  event.preventDefault(); // ページの再読み込みを止める
  clearErrors();

  const date = dateInput.value;
  if (!date) return showFieldError(dateInput, '日付を選んでください。');
  const weight = parseWeight(weightInput.value);
  if (weight.error) return showFieldError(weightInput, weight.error);

  const records = loadRecords();
  // 同じ日付の記録が(修正中の本人以外に)あれば確認する
  const duplicated = date !== editingDate && records.some((r) => r.date === date);
  if (duplicated && !confirm(`${formatDate(date)} の記録がすでにあります。上書きしますか?`)) return;

  // 同じ日付と修正前の記録を取り除いてから追加するので、1日1件になる
  const others = records.filter((r) => r.date !== date && r.date !== editingDate);
  others.push({
    date,
    weight: weight.value,
    condition: Number(form.elements.condition.value),
    memo: memoInput.value.trim(),
  });
  if (!saveRecords(others)) return;

  const message = editingDate ? '更新しました。' : '保存しました。';
  document.activeElement.blur(); // キーボードを閉じる
  resetForm();
  renderList();
  byId('status').textContent = message;
});

cancelButton.addEventListener('click', resetForm);

// アプリを開いたまま日付が変わったら、日付欄を今日に直す(自分で日付を変えていない場合のみ)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !editingDate && dateInput.value === defaultDate) {
    defaultDate = today();
    dateInput.value = defaultDate;
  }
});

// ---------- バックアップ(書き出し・読み込み) ----------

function showBackupMessage(error, status = '') {
  byId('backup-error').textContent = error;
  byId('backup-status').textContent = status;
}

function downloadFile(file) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000); // 保存が始まる前に消さないよう、少し待つ
}

async function exportRecords() {
  showBackupMessage('');
  const records = loadRecords();
  if (records.length === 0) return showBackupMessage('書き出す記録がありません');

  const data = { app: APP_NAME, exportedAt: new Date().toISOString(), formatVersion: FORMAT_VERSION, records };
  const file = new File([JSON.stringify(data, null, 2)], `weight-log-${today()}.json`, { type: 'application/json' });

  // iPhone では共有シート(「ファイルに保存」など)を使う
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return showBackupMessage('', `${records.length}件を書き出しました。`);
    } catch (error) {
      if (error.name === 'AbortError') return; // 自分で閉じた場合は何もしない
    }
  }
  downloadFile(file);
  showBackupMessage('', `${records.length}件を書き出しました。`);
}

// 日付欄が受け付ける日付かどうか
function isValidDate(date) {
  if (typeof date !== 'string' || date === '') return false;
  const probe = document.createElement('input');
  probe.type = 'date';
  probe.value = date;
  return probe.value === date;
}

// ファイルの1件を、入力欄から保存するときと同じ条件で確かめる。使えなければ null
function checkRecord(r) {
  if (!r || !isValidDate(r.date) || typeof r.weight !== 'number') return null;
  const weight = parseWeight(String(r.weight));
  if (weight.error) return null;
  if (!Number.isInteger(r.condition) || !CONDITION_LABELS[r.condition]) return null;
  const memo = r.memo === undefined ? '' : r.memo;
  if (typeof memo !== 'string' || memo.trim().length > memoInput.maxLength) return null;
  return { date: r.date, weight: weight.value, condition: r.condition, memo: memo.trim() };
}

// ファイルの中身を記録の配列にする。使えなければ { error: 注意文 }
function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (error) {
    return { error: 'ファイルが壊れているため読み込めません。' };
  }
  if (!data || data.app !== APP_NAME || data.formatVersion !== FORMAT_VERSION || !Array.isArray(data.records)) {
    return { error: 'このアプリで書き出したファイルではないため読み込めません。' };
  }
  const records = data.records.map(checkRecord);
  if (records.includes(null)) return { error: '正しくない記録が含まれているため読み込めません。' };
  if (new Set(records.map((r) => r.date)).size !== records.length) {
    return { error: '同じ日付の記録が重複しているため読み込めません。' };
  }
  if (records.length === 0) return { error: 'ファイルに記録がありません。' };
  return { records };
}

async function importRecords(file) {
  showBackupMessage('');
  let text;
  try {
    text = await file.text();
  } catch (error) {
    return showBackupMessage('ファイルを開けませんでした。');
  }
  const result = parseBackup(text);
  if (result.error) return showBackupMessage(result.error);

  const current = loadRecords();
  const imported = new Set(result.records.map((r) => r.date));
  const kept = current.filter((r) => !imported.has(r.date));
  const overwritten = current.length - kept.length;
  const added = result.records.length - overwritten;
  if (!confirm(`${added}件を追加、${overwritten}件を上書きします。読み込みますか?`)) return;

  clearErrors();
  if (!saveRecords([...kept, ...result.records])) {
    byId('save-error').textContent = '';
    return showBackupMessage('読み込んだ記録を保存できませんでした。');
  }
  if (imported.has(editingDate)) resetForm(); // 修正中の記録が置き換わった場合
  renderList();
  showBackupMessage('', `${added}件を追加、${overwritten}件を上書きしました。`);
}

byId('export-button').addEventListener('click', exportRecords);
byId('import-button').addEventListener('click', () => importFile.click());
importFile.addEventListener('change', () => {
  const file = importFile.files[0];
  importFile.value = ''; // 同じファイルをもう一度選べるようにする
  if (file) importRecords(file);
});

// ---------- オフライン対応 ----------

if ('serviceWorker' in navigator) {
  // 相対パスで登録する。失敗してもアプリはそのまま使える
  navigator.serviceWorker.register('sw.js').catch((error) => console.warn('オフライン対応を開始できません', error));
}

// 起動時の表示
resetForm();
renderList();
