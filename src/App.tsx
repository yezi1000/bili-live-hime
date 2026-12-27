import { useState, useEffect, useCallback } from "react";
import { AppSidebar, type TabType } from "@/components/app-sidebar";
import { LiveStreamSettings } from "@/view/live-stream-settings";
import { MoreSettings } from "@/view/more-settings";
import { Navbar } from "@/components/navbar";
import { StatusBar } from "@/components/status-bar";
import { LoginScreen } from "@/screens/login-screen";
import { LoadingScreen } from "@/screens/loading-screen";
import { useConfigStore } from "@/store/config";
import { Toaster } from "@/components/ui/sonner";
import { UserProfile } from "@/view/user-profile";
import { LiveRoomManager } from "@/view/manager/live-room-manager";
import { useWsStore } from "./store/ws";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { FloatingComments } from "@/view/floating-comments";
import { DetachedComments } from "@/view/detached-comments";
import { emitTo, listen } from "@tauri-apps/api/event";
import { configureDanmuSpeech } from "@/utils/danmu-tts";

type AuthState = "loading" | "login" | "authenticated";

export default function App() {
  const isCommentsWindow = getCurrentWindow().label === "comments";
  const [activeTab, setActiveTab] = useState<TabType>("account");
  const [authState, setAuthState] = useState<AuthState>("loading");
  const [commentsDetached, setCommentsDetached] = useState(false);
  const [listenersReady, setListenersReady] = useState(false);

  const init = useConfigStore((state) => state.init);
  const isInitialized = useConfigStore((state) => state.isInitialized);
  const theme = useConfigStore((state) => state.config.theme);
  const initListeners = useWsStore((state) => state.initListeners);

  // Both webviews receive the same events. Only the main one may speak.
  useEffect(() => {
    if (getCurrentWindow().label !== "main" || authState !== "authenticated")
      return;
    configureDanmuSpeech(useConfigStore.getState().config);
    const unsubscribe = useConfigStore.subscribe(({ config }) =>
      configureDanmuSpeech(config),
    );
    return () => {
      unsubscribe();
      configureDanmuSpeech(undefined);
    };
  }, [authState]);

  useEffect(() => {
    let disposed = false;
    const listener = initListeners();
    void listener.then(() => {
      if (!disposed) setListenersReady(true);
    });
    return () => {
      disposed = true;
      listener.then((f) => f());
    };
  }, [initListeners]);

  // Both windows listen, but only the main window starts a connection. A
  // rejected ticket or a manual disconnect must not trigger an automatic retry.
  useEffect(() => {
    if (!isCommentsWindow && listenersReady && authState === "authenticated") {
      void useWsStore.getState().connect();
    }
  }, [authState, isCommentsWindow, listenersReady]);

  useEffect(() => {
    if (isCommentsWindow) return;
    const unlisten = listen("comments-window-docked", () => {
      setCommentsDetached(false);
    });
    return () => {
      unlisten.then((dispose) => dispose());
    };
  }, [isCommentsWindow]);

  useEffect(() => {
    if (!isInitialized) {
      init();
    }
    document.documentElement.classList.remove("light", "dark");
    document.documentElement.classList.add(theme);
  }, [init, isInitialized, theme]);

  const handleValidationComplete = useCallback((isValid: boolean) => {
    if (isValid) {
      setAuthState("authenticated");
    } else {
      setAuthState("login");
    }
  }, []);

  const handleLoginSuccess = () => {
    setAuthState("loading");
  };

  const handleLogout = async () => {
    await useWsStore.getState().disconnect();
    useWsStore.setState(useWsStore.getInitialState());
    useConfigStore.getState().clearAuth();
    setCommentsDetached(false);
    void emitTo("comments", "account-logout");
    setAuthState("login");
  };

  const renderContent = () => {
    switch (authState) {
      case "loading":
        return (
          <LoadingScreen onValidationComplete={handleValidationComplete} />
        );
      case "login":
        return <LoginScreen onLoginSuccess={handleLoginSuccess} />;
      case "authenticated":
        return (
          <>
            <div className="flex flex-1 overflow-hidden">
              <AppSidebar activeTab={activeTab} onTabChange={setActiveTab} />
              <main
                className={
                  activeTab === "comments"
                    ? "min-w-0 flex-1 overflow-hidden p-5"
                    : "flex-1 overflow-y-auto p-8"
                }>
                <div
                  className={
                    activeTab === "comments" ? "h-full" : "mx-auto max-w-2xl"
                  }>
                  {activeTab === "account" && (
                    <UserProfile onLogout={handleLogout} />
                  )}
                  {activeTab === "stream" && <LiveStreamSettings />}
                  {activeTab === "comments" && (
                    <DetachedComments
                      detached={commentsDetached}
                      onDetach={() => setCommentsDetached(true)}
                      onDock={() => setCommentsDetached(false)}
                    />
                  )}
                  {activeTab === "manager" && <LiveRoomManager />}
                  {activeTab === "settings" && <MoreSettings />}
                </div>
              </main>
            </div>
            <StatusBar />
          </>
        );
    }
  };

  if (isCommentsWindow) {
    return isInitialized ? (
      <FloatingComments />
    ) : (
      <div className="flex h-screen items-center justify-center bg-transparent text-sm text-white/70">
        正在载入弹幕...
      </div>
    );
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden border border-border bg-background shadow-2xl">
      <Navbar />
      {isInitialized ? (
        renderContent()
      ) : (
        <div className="flex flex-1 items-center justify-center p-8">
          初始化中...
        </div>
      )}
      <Toaster />
    </div>
  );
}
