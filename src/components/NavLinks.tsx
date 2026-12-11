import { NavLink } from 'react-router-dom'
import { NAV } from '../links.ts'

type Props = {
  className?: string
  itemClassName?: string
  onNavigate?: () => void
}

export default function NavLinks({ className = '', itemClassName = '', onNavigate }: Props) {
  return (
    <ul className={className}>
      {NAV.map((item) => (
        <li key={item.label}>
          {'href' in item ? (
            <a href={item.href} className={`link-underline ${itemClassName}`} onClick={onNavigate}>
              {item.label}
            </a>
          ) : (
            <NavLink to={item.to} end className={`link-underline ${itemClassName}`} onClick={onNavigate}>
              {item.label}
            </NavLink>
          )}
        </li>
      ))}
    </ul>
  )
}
