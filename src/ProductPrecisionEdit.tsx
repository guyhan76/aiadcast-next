import {AcceptedAdEdit} from './AcceptedAdEdit';
import {PrecisionEditAction} from './PrecisionEditAction';
import {isEditableReferencedProduct} from './selective-source';
import type {Project} from './model';

type Props = Pick<Parameters<typeof PrecisionEditAction>[0], 'disabled' | 'getInput' | 'dimensionContext'> & {project: Project};

export function ProductPrecisionEdit({project, ...props}: Props) {
 if (isEditableReferencedProduct(project)) {
  return <AcceptedAdEdit project={project} referencedProduct disabled={props.disabled}/>;
 }
 return <PrecisionEditAction {...props}/>;
}
