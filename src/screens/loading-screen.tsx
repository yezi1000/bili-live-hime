import { useCallback, useEffect, useRef, useState } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useConfigStore } from "@/store/config";
import { initializeAccount } from "@/utils/initialize-account";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

interface LoadingScreenProps {
  onValidationComplete: (isValid: boolean) => void;
}

export function LoadingScreen({ onValidationComplete }: LoadingScreenProps) {
  const [status, setStatus] = useState("正在检查已保存的凭据...");
  const [error, setError] = useState("");
  const validating = useRef(false);

  const validate = useCallback(() => {
    if (validating.current) return;
    validating.current = true;
    void initializeAccount(setStatus).then(onValidationComplete, (cause) => {
      validating.current = false;
      setError(
        (cause instanceof Error ? cause.message : String(cause)) ||
          "初始化失败",
      );
    });
  }, [onValidationComplete]);

  useEffect(() => {
    validate();
  }, [validate]);

  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center">
          <CardTitle className="text-lg">哔哩哔哩直播姬（仮）</CardTitle>
          <CardDescription>初始化应用</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col items-center gap-4">
          {!error && <Spinner className="h-8 w-8 text-primary" />}
          <p className="text-center text-sm text-muted-foreground">{status}</p>
          {error && (
            <>
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
              <div className="flex gap-2">
                <Button
                  onClick={() => {
                    setError("");
                    validate();
                  }}>
                  重试
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    useConfigStore.getState().clearAuth();
                    onValidationComplete(false);
                  }}>
                  重新登录
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
