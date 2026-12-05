import { t } from '../../i18n';
export function HomeSkeleton() {
  return (
    <div className="hm-list" aria-busy="true" aria-label={t('Загружаем группы')} role="status">
      {[0, 1].map((i) => (
        <div key={i} className="hm-skel">
          <span className="hm-skel-mark" />
          <span className="hm-skel-lines">
            <span className="hm-skel-line" />
            <span className="hm-skel-line short" />
          </span>
          <span className="hm-skel-count" />
        </div>
      ))}
    </div>
  );
}
