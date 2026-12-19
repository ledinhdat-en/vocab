import type { ButtonHTMLAttributes } from 'react';
import { forwardRef } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline' | 'success';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const variantClasses: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-primary-foreground hover:bg-primary-hover shadow-subtle border border-transparent',
  secondary: 'bg-surface-secondary text-text-primary hover:opacity-90 border border-border',
  outline: 'bg-surface text-text-primary hover:bg-surface-secondary border border-border',
  ghost: 'bg-transparent text-text-secondary hover:text-text-primary hover:bg-surface-secondary border border-transparent',
  danger: 'bg-danger text-white hover:opacity-90 border border-transparent',
  success: 'bg-success text-white hover:opacity-90 border border-transparent',
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs rounded-[8px] gap-1.5',
  md: 'h-9 px-3.5 text-sm rounded-[9px] gap-2',
  lg: 'h-11 px-5 text-sm rounded-[10px] gap-2 font-semibold',
  icon: 'h-9 w-9 p-0 rounded-[9px] justify-center',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className = '', variant = 'secondary', size = 'md', type = 'button', ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={`inline-flex items-center justify-center font-medium transition-ui disabled:opacity-50 disabled:pointer-events-none select-none whitespace-nowrap ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
      {...props}
    />
  )
);
Button.displayName = 'Button';
