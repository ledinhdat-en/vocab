import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'Lỗi không xác định.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('LexiFlow UI ErrorBoundary:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-bg text-text-primary">
          <div className="max-w-md w-full p-6 rounded-card bg-surface border border-border space-y-4 text-center">
            <h1 className="text-lg font-semibold">Đã xảy ra lỗi hiển thị</h1>
            <p className="text-xs text-text-secondary leading-relaxed">{this.state.message}</p>
            <Button
              variant="primary"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
            >
              Tải lại ứng dụng
            </Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
