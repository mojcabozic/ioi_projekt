import { createContext, useContext, type AnchorHTMLAttributes, type MouseEvent } from 'react';

export const NavigationContext = createContext<((path: string) => void) | null>(null);

interface InternalLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  href: string;
}

export function InternalLink({ href, onClick, children, ...rest }: InternalLinkProps) {
  const navigate = useContext(NavigationContext);
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (!navigate || event.defaultPrevented) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) {
      return;
    }
    if (event.currentTarget.target && event.currentTarget.target !== '_self') return;
    event.preventDefault();
    navigate(href);
  };
  return (
    <a href={href} onClick={handleClick} {...rest}>
      {children}
    </a>
  );
}
