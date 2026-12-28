import { t } from '../i18n.ts'

/** The words "under construction" beside the name of a planned page in the menu, the page tabs, the search and the shortcuts. */
export function SoonMark() {
  return <span className="ms-auto shrink-0 whitespace-nowrap rounded bg-amber-100 px-1.5 text-[0.7rem] font-medium leading-5 text-amber-800">{t('web.planned.badge')}</span>
}
