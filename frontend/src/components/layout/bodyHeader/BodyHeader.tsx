import { FaPlus } from 'react-icons/fa';
import { Button } from '../..';
import { ModalPost } from '../modal/ModalPost';
import { openModal } from '../../../utils/modal.utils';
import { SECTION_GUIDES, type SectionGuide } from '../../../constants/sectionGuides';

import './body-header.css';

interface BodyHeaderProps {
  title: string;
  description: string;
  isMobile?: boolean;
  infoModal?: SectionGuide;
  button?: {
    label: string;
    labelLoading: string;
    className: string;
    onClick: () => void;
    visible: boolean;
  };
}

export const BodyHeader = ({
  title,
  description,
  isMobile,
  infoModal,
  button = {
    label: 'Registrar',
    labelLoading: 'Registrando...',
    className: 'btn-add-account',
    onClick: () => { },
    visible: false,
  },
}: BodyHeaderProps) => {
  const guide = infoModal || SECTION_GUIDES[title];

  return (
    <>
      {isMobile ? (
        <div className="body-header">
          <div className="body-header__title-row">
            <h1 className="body-header__title">{title}</h1>
            {guide && (
              <button
                type="button"
                className="body-header__info-btn"
                onClick={() => openModal({ idModal: guide.modalId })}
                title="Ver guía de uso de esta sección"
              >
                <span>+ info</span>
              </button>
            )}
          </div>
          <p className="body-header__description">{description}</p>
          {button.visible && (
            <Button
              className={button.className}
              onClick={button.onClick}
            >
              <FaPlus size={14} className={`${button.className}__icon`} />
              <span className={`${button.className}__text`}>{button.label}</span>
            </Button>
          )}
        </div>
      ) : (
        <div className="body-header">
          <div className="body-header__presentation">
            <div className="body-header__title-row">
              <h1 className="body-header__title">{title}</h1>
              {guide && (
                <button
                  type="button"
                  className="body-header__info-btn"
                  onClick={() => openModal({ idModal: guide.modalId })}
                  title="Ver guía de uso de esta sección"
                >
                  <span>+ info</span>
                </button>
              )}
            </div>
            <p className="body-header__description">{description}</p>
          </div>
          <div className="body-header__actions">
            {button.visible && (
              <Button
                className={button.className}
                onClick={button.onClick}
              >
                <FaPlus size={14} className={`${button.className}__icon`} />
                <span className={`${button.className}__text`}>{button.label}</span>
              </Button>
            )}
          </div>
        </div>
      )}

      {guide && (
        <ModalPost
          id={guide.modalId}
          title={guide.modalTitle}
          customFooter={
            <button
              type="button"
              className="btn-submit-post"
              data-bs-dismiss="modal"
            >
              Entendido
            </button>
          }
        >
          {guide.content}
        </ModalPost>
      )}
    </>
  );
};
