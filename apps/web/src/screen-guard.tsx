// One small error boundary around a screen or a sheet: the frame stays, and one calm panel takes the place.
import { Component, Fragment } from "react";
import type { ErrorInfo, ReactNode } from "react";
import { Button, Page } from "./ui.tsx";
import {
  SCREEN_GUARD_START,
  screenGuardFailed,
  screenGuardRetry,
  screenGuardView,
} from "./screen-guard-model.ts";
import type { ScreenGuardStatus } from "./screen-guard-model.ts";

interface ScreenGuardProps {
  children: ReactNode;
  /** Called when Go to Today is chosen, after the guard clears its panel. */
  onToday?: () => void;
}

type ScreenGuardState = ScreenGuardStatus;

export class ScreenGuard extends Component<ScreenGuardProps, ScreenGuardState> {
  state: ScreenGuardState = { ...SCREEN_GUARD_START };
  private logged = false;

  static getDerivedStateFromError(): Partial<ScreenGuardState> {
    return screenGuardFailed();
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    if (this.logged) return;
    this.logged = true;
    console.error(error, info.componentStack);
  }

  private retry = (): void => {
    this.logged = false;
    this.setState((state) => screenGuardRetry(state));
  };

  private goToday = (): void => {
    this.logged = false;
    this.setState((state) => screenGuardRetry(state));
    this.props.onToday?.();
  };

  render(): ReactNode {
    if (!this.state.failed) {
      return <Fragment key={this.state.attempt}>{this.props.children}</Fragment>;
    }
    const view = screenGuardView();
    return (
      <Page title={view.title}>
        <section role="alert" className="rounded-card border border-border bg-surface px-6 py-12 text-center">
          <div className="mx-auto max-w-form">
            <p className="break-words text-md text-text-secondary">{view.body}</p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <Button onClick={this.retry}>{view.tryAgainLabel}</Button>
              <Button look="secondary" onClick={this.goToday}>{view.goTodayLabel}</Button>
            </div>
          </div>
        </section>
      </Page>
    );
  }
}
