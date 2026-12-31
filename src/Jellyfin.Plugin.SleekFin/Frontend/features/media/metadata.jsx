import { dom, h, item, Meta, render } from '../../shared/runtime.js';

const records = new Map();

export function cardFacts(mediaItem, type, original) {
  const values = [];
  const score = Number(mediaItem?.CommunityRating || 0);
  const episode = mediaItem?.ParentIndexNumber && mediaItem?.IndexNumber ? `S${mediaItem.ParentIndexNumber}:E${mediaItem.IndexNumber}` : '';
  const date = /^\d{4}(?:\s*-\s*(?:\d{4}|Present))?$/.test(original) ? original : item.year(mediaItem);
  const fallback = item.formatRuntime(mediaItem?.RunTimeTicks) || mediaItem?.OfficialRating || mediaItem?.Status || '';

  if (score > 0) {
    values.push({ accent: true, icon: 'star', text: score.toFixed(1) });
  }
  if (type === 'Episode' && episode) {
    values.push({ text: episode });
  } else if (date) {
    values.push({ text: date });
  }
  if (values.length < 2 && fallback) {
    values.push({ text: fallback });
  }
  values.push({ text: item.typeLabel(type) });
  return values.slice(0, 3);
}

function clearRecord(card) {
  const record = records.get(card);
  if (!record) return;
  records.delete(card);
  record.observer?.disconnect();
}

function resetMetadataRecords() {
  Array.from(records.keys()).forEach(clearRecord);
}

export function resetMetadataContent() {
  records.forEach((record) => {
    record.fittedSignature = null;
    record.widthDirty = true;
  });
}

export function invalidateMetadataWidth() {
  // Without ResizeObserver, window resize is the only cheap width invalidation signal. Element-only
  // changes cannot be detected without reintroducing geometry reads into every reconcile.
  records.forEach((record) => {
    if (!record.observer) record.widthDirty = true;
  });
}

function unmountMetadata(element) {
  const card = element.closest('.card');
  if (card) clearRecord(card);
  render(null, element);
  element.remove();
}

export function cleanupMetadata(scope = document) {
  scope.querySelectorAll('[data-sleekfin-media-meta]').forEach(unmountMetadata);
  scope.querySelectorAll('.sleekfin-media-meta-source').forEach((element) => {
    element.classList.remove('sleekfin-media-meta-source');
  });
  if (scope === document) {
    resetMetadataRecords();
    return;
  }
  Array.from(records.keys()).forEach((card) => {
    if (scope.contains(card) || !dom.isConnected(card)) clearRecord(card);
  });
}

export function cleanupInactiveMetadata(activeCards) {
  Array.from(records.keys()).forEach((card) => {
    if (!activeCards.has(card) || !dom.isConnected(card)) clearRecord(card);
  });
  document.querySelectorAll('[data-sleekfin-media-meta], .sleekfin-media-meta-source').forEach((element) => {
    const card = element.closest('.card');
    if (!card || !activeCards.has(card)) {
      if (element.matches('[data-sleekfin-media-meta]')) {
        unmountMetadata(element);
      } else {
        element.classList.remove('sleekfin-media-meta-source');
      }
    }
  });
}

function sourceElement(card) {
  return Array.from(card.querySelectorAll('.cardText-secondary')).find((element) => !element.hasAttribute('data-sleekfin-media-meta')) || null;
}

function metadataElement(card, source) {
  let changed = false;
  let element = card.querySelector('[data-sleekfin-media-meta]');
  if (!element) {
    element = document.createElement('div');
    element.className = 'cardText cardText-secondary sleekfin-meta';
    element.dataset.sleekfinMediaMeta = 'true';
    changed = true;
  }
  if (!element.classList.contains('sleekfin-meta')) {
    element.classList.add('sleekfin-meta');
    changed = true;
  }

  card.querySelectorAll('.sleekfin-media-meta-source').forEach((candidate) => {
    if (candidate !== source && candidate.classList.contains('sleekfin-media-meta-source')) {
      candidate.classList.remove('sleekfin-media-meta-source');
      changed = true;
    }
  });
  if (source) {
    if (!source.classList.contains('sleekfin-media-meta-source')) {
      source.classList.add('sleekfin-media-meta-source');
      changed = true;
    }
    if (element.previousElementSibling !== source) {
      dom.insertAfter(source, element);
      changed = true;
    }
  } else if (!dom.isConnected(element)) {
    const title = card.querySelector('.cardText-first');
    if (title) {
      dom.insertAfter(title, element);
      changed = true;
    }
  }
  return { element, changed };
}

export function fitMetadata(element) {
  if (!dom.isVisible(element)) return null;

  const entries = Array.from(element.children);
  entries.forEach((entry) => { entry.style.display = ''; });
  const bounds = element.getBoundingClientRect();
  const overflowing = entries.map((entry) => {
    const entryBounds = entry.getBoundingClientRect();
    return entryBounds.left < bounds.left || entryBounds.right > bounds.right;
  });
  entries.forEach((entry, index) => { entry.style.display = overflowing[index] ? 'none' : ''; });
  return bounds.width;
}

function needsFit(record) {
  return record.fittedSignature !== record.signature || record.widthDirty;
}

function fitRecord(record) {
  if (records.get(record.card) !== record || !dom.isConnected(record.element)) return;
  const width = fitMetadata(record.element);
  if (width === null) {
    record.fittedSignature = null;
    return;
  }
  record.width = width;
  record.fittedSignature = record.signature;
  record.widthDirty = false;
}

function observeWidth(record) {
  if (typeof ResizeObserver !== 'function') return;
  record.observer = new ResizeObserver(() => {
    if (records.get(record.card) !== record || !dom.isConnected(record.element)) return;
    // Measure outside reconcile with the same root rectangle as fitMetadata so a synchronous fit
    // can absorb the pending notification instead of being repeated.
    const width = record.element.getBoundingClientRect().width;
    if (record.width === width) return;
    record.width = width;
    record.widthDirty = true;
    record.schedule?.();
  });
  record.observer.observe(record.element);
}

function contentSignature(card, mediaItem, type, original, values) {
  return JSON.stringify({
    id: card.dataset.id || '',
    state: mediaItem === undefined ? 'loading' : mediaItem === null ? 'missing' : 'ready',
    type,
    original,
    rating: mediaItem?.CommunityRating,
    parentIndex: mediaItem?.ParentIndexNumber,
    index: mediaItem?.IndexNumber,
    productionYear: mediaItem?.ProductionYear,
    premiereDate: mediaItem?.PremiereDate,
    runtimeTicks: mediaItem?.RunTimeTicks,
    officialRating: mediaItem?.OfficialRating,
    status: mediaItem?.Status,
    values,
  });
}

export function renderMetadata(card, mediaItem, schedule) {
  const type = mediaItem?.Type || card.dataset.type || '';
  if (!item.typeLabel(type) || type === 'CollectionFolder') {
    cleanupMetadata(card);
    return;
  }

  const source = sourceElement(card);
  const original = source?.textContent.trim() || '';
  const values = cardFacts(mediaItem, type, original);
  const signature = contentSignature(card, mediaItem, type, original, values);
  const { element, changed } = metadataElement(card, source);
  if (!dom.isConnected(element)) {
    clearRecord(card);
    return;
  }

  const id = card.dataset.id || '';
  let record = records.get(card);
  if (record && record.element !== element) {
    clearRecord(card);
    record = null;
  }
  if (!record) {
    record = {
      card,
      id,
      element,
      source,
      schedule,
      observer: null,
      signature: null,
      fittedSignature: null,
      width: null,
      widthDirty: true,
    };
    records.set(card, record);
    observeWidth(record);
  }

  const contentChanged = changed || record.id !== id || record.source !== source || record.signature !== signature;
  record.id = id;
  record.source = source;
  record.schedule = schedule;
  if (contentChanged) {
    record.signature = signature;
    record.fittedSignature = null;
    render(<Meta values={values} />, element);
    fitRecord(record);
  } else if (needsFit(record)) {
    fitRecord(record);
  }
}
