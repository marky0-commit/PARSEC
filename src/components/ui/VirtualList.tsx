import { useState } from 'react';
import type { ReactNode } from 'react';

interface VirtualListProps<T> {
  items: readonly T[];
  itemHeight: number;
  viewportHeight: number;
  getKey: (item: T) => string;
  ariaLabel: string;
  renderItem: (item: T, index: number) => ReactNode;
}

const OVERSCAN_ROWS = 4;

export function VirtualList<T>({
  items,
  itemHeight,
  viewportHeight,
  getKey,
  ariaLabel,
  renderItem,
}: VirtualListProps<T>) {
  const [scrollTop, setScrollTop] = useState(0);
  const startIndex = Math.max(
    0,
    Math.floor(scrollTop / itemHeight) - OVERSCAN_ROWS,
  );
  const visibleRowCount = Math.ceil(viewportHeight / itemHeight);
  const endIndex = Math.min(
    items.length,
    startIndex + visibleRowCount + OVERSCAN_ROWS * 2,
  );
  const visibleItems = items.slice(startIndex, endIndex);

  return (
    <div
      className="virtual-list"
      role="list"
      aria-label={ariaLabel}
      style={{ height: Math.min(viewportHeight, items.length * itemHeight) }}
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
    >
      <div
        className="virtual-list-spacer"
        style={{ height: items.length * itemHeight }}
      >
        {visibleItems.map((item, offset) => {
          const index = startIndex + offset;
          return (
            <div
              className="virtual-list-row"
              key={getKey(item)}
              role="listitem"
              style={{
                height: itemHeight,
                transform: `translate3d(0, ${index * itemHeight}px, 0)`,
              }}
            >
              {renderItem(item, index)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
