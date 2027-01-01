import { useEffect } from 'react';

// Panels float over the full-screen maps. Tell the map which part they cover, so that
// centring and zoom-to-fit use the visible part, and keep the map credits above them.
export default function useMapSheet(mapRef, sheetRef, coverRef, deps) {
  useEffect(() => {
    const sheet = sheetRef.current;
    const cover = coverRef.current;
    if (!sheet || !cover) return;
    const page = sheet.parentElement;
    const update = () => {
      if (page.classList.contains('winning')) return; // a win frames the map itself
      const beside = sheet.offsetWidth < page.offsetWidth * 0.7; // desktop: a panel at the side
      const gap = page.offsetHeight - sheet.offsetTop - sheet.offsetHeight; // the floating menu below
      page.style.setProperty('--sheet', beside ? '0px' : `${sheet.offsetHeight + gap}px`);
      page.style.setProperty('--side', beside ? `${sheet.offsetWidth + 16}px` : '0px');
      const padding = beside ? { top: 70, right: sheet.offsetWidth + 16, bottom: 0, left: 0 }
        : { top: 70, right: 0, bottom: cover.offsetHeight + gap, left: 0 };
      const map = mapRef.current;
      if (!map) return;
      // Changing the padding stops a camera animation, so let it finish first.
      if (map.isMoving()) { map.once('moveend', update); return; }
      const now = map.getPadding();
      if (Object.keys(padding).some((side) => now[side] !== padding[side])) map.setPadding(padding);
    };
    const observer = new ResizeObserver(update);
    [sheet, cover, page].forEach((element) => observer.observe(element));
    return () => { observer.disconnect(); mapRef.current?.off('moveend', update); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
