import { createContext, useContext } from 'react';

export type AppLayoutContextValue = {
  sidebarFolded: boolean;
  setSidebarFolded: (folded: boolean) => void;
  toggleSidebar: () => void;
  fullScreen: boolean;
  enterFullScreen: () => void;
  exitFullScreen: () => void;
  toggleFullScreen: () => void;
};

export const AppLayoutContext = createContext<AppLayoutContextValue>({
  sidebarFolded: false,
  setSidebarFolded: () => {},
  toggleSidebar: () => {},
  fullScreen: false,
  enterFullScreen: () => {},
  exitFullScreen: () => {},
  toggleFullScreen: () => {},
});

export function useAppLayout() {
  return useContext(AppLayoutContext);
}
