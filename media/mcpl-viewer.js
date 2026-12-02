(() => {
  const vscode = acquireVsCodeApi();
  const table = document.getElementById('mcpl-table');
  const menu = document.getElementById('mcpl-context-menu');
  const rowsElement = document.getElementById('mcpl-rows');
  const topSpacer = document.getElementById('mcpl-top-spacer');
  const bottomSpacer = document.getElementById('mcpl-bottom-spacer');
  const scrollContainer = table?.closest('.table-wrap');
  if (!table || !menu || !rowsElement || !topSpacer || !bottomSpacer || !scrollContainer) {
    return;
  }

  let selectedCells = [];
  let selectionBounds;
  let anchor;
  let selectionMode = 'cell';
  let selecting = false;
  let resizeState;
  let columnWidths = {};
  let rowHeights = {};
  let pendingRequest;
  let requestId = 0;
  const rowCount = Number(table.dataset.rowCount);
  const initialEnd = Number(table.dataset.windowEnd);
  const maxVirtualHeight = 15000000;
  const rowUnit = Math.min(26, maxVirtualHeight / Math.max(1, rowCount));
  const windowSize = 160;
  const overscan = 40;
  const resizeHandle = 5;

  const getCell = target => target instanceof Element ? target.closest('td[data-col], th[data-col], th[data-corner]') : null;
  const cellRow = cell => Number(cell.getAttribute('data-row'));
  const cellCol = cell => Number(cell.getAttribute('data-col'));
  const heightBetween = (start, end) => {
    let height = Math.max(0, end - start) * rowUnit;
    for (const [rowText, rowHeight] of Object.entries(rowHeights)) {
      const row = Number(rowText);
      if (row >= start && row < end) height += rowHeight - rowUnit;
    }
    return Math.max(0, Math.round(height));
  };
  const updateSpacerHeights = () => {
    topSpacer.style.height = `${heightBetween(0, Number(table.dataset.windowStart))}px`;
    bottomSpacer.style.height = `${heightBetween(Number(table.dataset.windowEnd), rowCount)}px`;
  };
  const paintSelection = () => {
    selectedCells.forEach(cell => cell.classList.remove('selected'));
    selectedCells = [];
    if (!selectionBounds) return;
    const selectedRows = selectionBounds.rows ? new Set(selectionBounds.rows) : undefined;
    selectedCells = Array.from(table.querySelectorAll('td[data-row][data-col], th[data-row][data-col]'))
      .filter(cell => cellCol(cell) >= selectionBounds.minCol && cellCol(cell) <= selectionBounds.maxCol &&
        ((cell.tagName === 'TH' && selectionBounds.includeHeadings) ||
          (selectedRows
            ? selectedRows.has(cellRow(cell))
            : cellRow(cell) >= selectionBounds.minRow && cellRow(cell) <= selectionBounds.maxRow)));
    selectedCells.forEach(cell => cell.classList.add('selected'));
  };
  const applySizes = () => {
    for (const [column, width] of Object.entries(columnWidths)) applyColumnWidth(Number(column), width);
    for (const [row, height] of Object.entries(rowHeights)) {
      const pixels = `${height}px`;
      table.querySelectorAll(`tbody [data-row="${row}"]`).forEach(cell => {
        cell.style.height = pixels;
        cell.style.minHeight = pixels;
      });
    }
    updateSpacerHeights();
  };
  const renderWindow = (start, end, rowsHtml) => {
    table.dataset.windowStart = String(start);
    table.dataset.windowEnd = String(end);
    rowsElement.innerHTML = rowsHtml;
    updateSpacerHeights();
    applySizes();
    paintSelection();
  };
  const requestWindow = () => {
    if (rowCount <= windowSize) return;
    const headerHeight = table.tHead?.getBoundingClientRect().height || rowUnit;
    let remaining = Math.max(0, scrollContainer.scrollTop - headerHeight);
    const currentStart = Number(table.dataset.windowStart);
    const currentEnd = Number(table.dataset.windowEnd);
    const topHeight = topSpacer?.getBoundingClientRect().height || heightBetween(0, currentStart);
    let firstVisible;
    let anchorFraction = 0;
    if (remaining < topHeight) {
      let low = 0;
      let high = currentStart;
      while (low < high) {
        const middle = Math.floor((low + high + 1) / 2);
        if (heightBetween(0, middle) <= remaining) low = middle;
        else high = middle - 1;
      }
      firstVisible = low;
      anchorFraction = Math.max(0, Math.min(1, (remaining - heightBetween(0, low)) / Math.max(1, heightBetween(low, low + 1))));
    } else {
      remaining -= topHeight;
      const renderedRows = rowsElement.querySelectorAll('tr[data-row]');
      firstVisible = currentEnd;
      let found = false;
      for (const row of renderedRows) {
        const rowHeight = row.getBoundingClientRect().height || rowUnit;
        if (remaining < rowHeight) {
          firstVisible = Number(row.getAttribute('data-row'));
          anchorFraction = Math.max(0, Math.min(1, remaining / rowHeight));
          found = true;
          break;
        }
        remaining -= rowHeight;
      }
      if (!found) {
        let low = currentEnd;
        let high = rowCount;
        while (low < high) {
          const middle = Math.floor((low + high + 1) / 2);
          if (heightBetween(currentEnd, middle) <= remaining) low = middle;
          else high = middle - 1;
        }
        firstVisible = low;
        anchorFraction = Math.max(0, Math.min(1, (remaining - heightBetween(currentEnd, low)) / Math.max(1, heightBetween(low, low + 1))));
      }
    }
    firstVisible = Math.min(rowCount - 1, Math.max(0, firstVisible));
    if (firstVisible >= currentStart + overscan && firstVisible < currentEnd - overscan) return;
    const start = Math.max(0, Math.min(rowCount - windowSize, firstVisible - overscan));
    const end = Math.min(rowCount, start + windowSize);
    if (start === currentStart && end === currentEnd) return;
    if (pendingRequest && pendingRequest.start === start && pendingRequest.end === end) {
      pendingRequest.anchorRow = firstVisible;
      pendingRequest.anchorFraction = anchorFraction;
      return;
    }
    requestId += 1;
    pendingRequest = { start, end, requestId, anchorRow: firstVisible, anchorFraction };
    vscode.postMessage({ type: 'loadRows', start, end, requestId });
  };
  const restoreScrollAnchor = (row, fraction) => {
    const target = rowsElement.querySelector(`tr[data-row="${row}"]`);
    if (!target) return;
    const headerHeight = table.tHead?.getBoundingClientRect().height || rowUnit;
    const topHeight = topSpacer?.getBoundingClientRect().height || heightBetween(0, Number(table.dataset.windowStart));
    let precedingHeight = 0;
    for (const renderedRow of rowsElement.querySelectorAll('tr[data-row]')) {
      if (renderedRow === target) break;
      precedingHeight += renderedRow.getBoundingClientRect().height || rowUnit;
    }
    const rowHeight = target.getBoundingClientRect().height || rowUnit;
    scrollContainer.scrollTop = headerHeight + topHeight + precedingHeight + rowHeight * fraction;
  };
  const getResizeTarget = (cell, event) => {
    if (!cell) return null;
    const rect = cell.getBoundingClientRect();
    if (cellCol(cell) === -1 && cell.hasAttribute('data-row') && rect.height > 0 && Math.abs(rect.bottom - event.clientY) <= resizeHandle) {
      return { axis: 'row', index: cellRow(cell), size: rect.height, position: event.clientY };
    }
    if (cell.hasAttribute('data-col') && rect.width > 0 && Math.abs(rect.right - event.clientX) <= resizeHandle) {
      return { axis: 'column', index: cellCol(cell), size: rect.width, position: event.clientX };
    }
    return null;
  };
  const applyColumnWidth = (column, width) => {
    const pixels = `${Math.max(40, Math.round(width))}px`;
    columnWidths[String(column)] = Math.max(40, Math.round(width));
    table.querySelectorAll(`[data-col="${column}"]`).forEach(cell => {
      cell.style.boxSizing = 'border-box';
      cell.style.width = pixels;
      cell.style.minWidth = pixels;
      cell.style.maxWidth = pixels;
    });
  };
  const applyRowHeight = (row, height) => {
    const pixels = `${Math.max(22, Math.round(height))}px`;
    rowHeights[String(row)] = Math.max(22, Math.round(height));
    table.querySelectorAll(`tbody [data-row="${row}"]`).forEach(cell => {
      cell.style.height = pixels;
      cell.style.minHeight = pixels;
    });
    updateSpacerHeights();
  };
  const clearSelection = () => {
    selectedCells.forEach(cell => cell.classList.remove('selected'));
    selectedCells = [];
    selectionBounds = undefined;
  };
  const setSelection = (cells, bounds) => {
    clearSelection();
    selectionBounds = bounds;
    selectedCells = [...new Set(cells)];
    selectedCells.forEach(cell => cell.classList.add('selected'));
  };
  const selectCellRange = (start, end) => {
    const minRow = Math.min(start.row, end.row);
    const maxRow = Math.max(start.row, end.row);
    const minCol = Math.min(start.col, end.col);
    const maxCol = Math.max(start.col, end.col);
    const bounds = { minRow, maxRow, minCol, maxCol, includeHeadings: minRow < 0 };
    const cells = Array.from(table.querySelectorAll('td[data-row][data-col], th[data-row][data-col]'))
      .filter(cell => cellRow(cell) >= minRow && cellRow(cell) <= maxRow && cellCol(cell) >= minCol && cellCol(cell) <= maxCol);
    setSelection(cells, bounds);
  };
  const selectColumnRange = (first, last) => {
    const min = Math.min(first, last);
    const max = Math.max(first, last);
    const bounds = { minRow: 0, maxRow: rowCount - 1, minCol: min, maxCol: max, includeHeadings: true };
    setSelection(Array.from(table.querySelectorAll('th[data-col], tbody td[data-col]'))
      .filter(cell => cellCol(cell) >= min && cellCol(cell) <= max && cellCol(cell) >= 0), bounds);
  };
  const selectRowRange = (first, last) => {
    const min = Math.min(first, last);
    const max = Math.max(first, last);
    const bounds = { minRow: min, maxRow: max, minCol: -1, maxCol: table.querySelectorAll('thead th[data-col]').length - 1, includeHeadings: false };
    setSelection(Array.from(table.querySelectorAll('tbody td[data-row]'))
      .filter(cell => cellRow(cell) >= min && cellRow(cell) <= max), bounds);
  };
  const selectRows = rows => {
    const selectedRows = [...new Set(rows)].sort((a, b) => a - b);
    if (!selectedRows.length) {
      clearSelection();
      selectionMode = 'cell';
      anchor = undefined;
      return;
    }
    const bounds = {
      minRow: selectedRows[0],
      maxRow: selectedRows[selectedRows.length - 1],
      minCol: -1,
      maxCol: table.querySelectorAll('thead th[data-col]').length - 1,
      includeHeadings: false,
      rows: selectedRows
    };
    const selectedRowSet = new Set(selectedRows);
    setSelection(Array.from(table.querySelectorAll('tbody td[data-row]'))
      .filter(cell => selectedRowSet.has(cellRow(cell))), bounds);
  };
  const toggleRowSelection = row => {
    let rows = [];
    if (selectionMode === 'multiRow') {
      rows = selectionBounds?.rows || [];
    } else if (selectionMode === 'row' && selectionBounds) {
      rows = Array.from({ length: selectionBounds.maxRow - selectionBounds.minRow + 1 }, (_, index) => selectionBounds.minRow + index);
    }
    const selectedRows = new Set(rows);
    if (selectedRows.has(row)) selectedRows.delete(row);
    else selectedRows.add(row);
    selectionMode = 'multiRow';
    anchor = undefined;
    selectRows([...selectedRows]);
  };
  const selectAll = () => {
    selectionMode = 'all';
    anchor = undefined;
    setSelection(Array.from(table.querySelectorAll('td, th')),
      { minRow: -1, maxRow: rowCount - 1, minCol: -1, maxCol: table.querySelectorAll('thead th[data-col]').length - 1, includeHeadings: true });
  };
  const startSelection = (cell, extend) => {
    if (cell.hasAttribute('data-corner')) {
      selectAll();
      return;
    }
    if (extend && anchor && cell.hasAttribute('data-row')) {
      if (cell.tagName === 'TH' && selectionMode === 'column') {
        selectColumnRange(anchor.col, cellCol(cell));
        return;
      }
      if (cellCol(cell) === -1 && selectionMode === 'row') {
        selectRowRange(anchor.row, cellRow(cell));
        return;
      }
      if ((selectionMode === 'cell' || selectionMode === 'range') && cell.hasAttribute('data-col')) {
        selectionMode = 'range';
        selectCellRange(anchor, { row: cellRow(cell), col: cellCol(cell) });
        return;
      }
    }
    if (cell.tagName === 'TH' && cell.hasAttribute('data-col') && cellCol(cell) >= 0) {
      selectionMode = 'column';
      anchor = { col: cellCol(cell) };
      selectColumnRange(anchor.col, anchor.col);
    } else if (cellCol(cell) === -1 && cell.hasAttribute('data-row')) {
      selectionMode = 'row';
      anchor = { row: cellRow(cell) };
      selectRowRange(anchor.row, anchor.row);
    } else if (cell.hasAttribute('data-row')) {
      selectionMode = 'cell';
      anchor = { row: cellRow(cell), col: cellCol(cell) };
      selectCellRange(anchor, anchor);
    }
  };
  const copySelection = (format = 'tsv') => {
    if (!selectionBounds || selectionBounds.maxCol < 0 ||
      (selectionBounds.maxRow < 0 && !selectionBounds.includeHeadings)) {
      return false;
    }
    vscode.postMessage({ type: 'copyRange', selection: selectionBounds, format });
    return true;
  };
  const hideMenu = () => { menu.hidden = true; };
  const showMenu = (event, cell) => {
    if (!cell.classList.contains('selected')) {
      startSelection(cell, false);
    }
    menu.hidden = false;
    menu.style.left = `${Math.max(0, Math.min(event.clientX, window.innerWidth - menu.offsetWidth))}px`;
    menu.style.top = `${Math.max(0, Math.min(event.clientY, window.innerHeight - menu.offsetHeight))}px`;
  };

  table.addEventListener('mousedown', event => {
    const cell = getCell(event.target);
    if (!cell || event.button !== 0) return;
    const edge = getResizeTarget(cell, event);
    if (edge) {
      resizeState = edge;
      table.style.cursor = edge.axis === 'column' ? 'col-resize' : 'row-resize';
      event.preventDefault();
      return;
    }
    event.preventDefault();
    if ((event.ctrlKey || event.metaKey) && cellCol(cell) === -1 && cell.hasAttribute('data-row')) {
      toggleRowSelection(cellRow(cell));
      selecting = false;
      cell.focus();
      return;
    }
    startSelection(cell, event.shiftKey);
    selecting = true;
    cell.focus();
  });
  table.addEventListener('mousemove', event => {
    if (!selecting && !resizeState) {
      const edge = getResizeTarget(getCell(event.target), event);
      table.style.cursor = edge?.axis === 'column' ? 'col-resize' : edge?.axis === 'row' ? 'row-resize' : '';
    }
    if (!selecting || !anchor) return;
    const cell = getCell(event.target);
    if (!cell) return;
    if (selectionMode === 'cell' || selectionMode === 'range') {
      if (cell.hasAttribute('data-row') && cell.hasAttribute('data-col')) {
        selectCellRange(anchor, { row: cellRow(cell), col: cellCol(cell) });
      }
    } else if (selectionMode === 'column' && cellCol(cell) >= 0) {
      const header = cell.tagName === 'TH'
        ? cell
        : table.querySelector(`thead th[data-col="${cellCol(cell)}"]`);
      if (header) selectColumnRange(anchor.col, cellCol(header));
    } else if (selectionMode === 'row' && cell.hasAttribute('data-row')) {
      const rowIndex = cellCol(cell) === -1
        ? cell
        : table.querySelector(`tbody td[data-col="-1"][data-row="${cellRow(cell)}"]`);
      if (rowIndex) selectRowRange(anchor.row, cellRow(rowIndex));
    }
  });
  document.addEventListener('mousemove', event => {
    if (!resizeState) return;
    const delta = event[resizeState.axis === 'column' ? 'clientX' : 'clientY'] - resizeState.position;
    if (resizeState.axis === 'column') {
      applyColumnWidth(resizeState.index, resizeState.size + delta);
    } else {
      applyRowHeight(resizeState.index, resizeState.size + delta);
    }
    event.preventDefault();
  });
  document.addEventListener('mouseup', () => {
    selecting = false;
    resizeState = undefined;
    table.style.cursor = '';
  });
  table.addEventListener('contextmenu', event => {
    const cell = getCell(event.target);
    if (!cell) return;
    event.preventDefault();
    showMenu(event, cell);
  });
  menu.addEventListener('click', event => {
    const button = event.target.closest('button[data-format]');
    if (!button) return;
    copySelection(button.dataset.format);
    hideMenu();
  });
  document.addEventListener('click', event => {
    if (!menu.contains(event.target)) hideMenu();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') hideMenu();
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
      event.preventDefault();
      selectAll();
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c' && selectedCells.length) {
      if (copySelection()) event.preventDefault();
    }
  });
  document.addEventListener('copy', event => {
    if (copySelection()) event.preventDefault();
  });
  window.addEventListener('message', event => {
    const message = event.data;
    if (message?.type !== 'rows' || !pendingRequest || message.requestId !== pendingRequest.requestId || typeof message.rowsHtml !== 'string') return;
    const anchorRow = pendingRequest.anchorRow;
    const anchorFraction = pendingRequest.anchorFraction;
    renderWindow(message.start, message.end, message.rowsHtml);
    pendingRequest = undefined;
    restoreScrollAnchor(anchorRow, anchorFraction);
    requestWindow();
  });
  scrollContainer.addEventListener('scroll', requestWindow, { passive: true });
  renderWindow(0, initialEnd, rowsElement.innerHTML);
})();
