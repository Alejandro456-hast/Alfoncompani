import { SetMetadata } from '@nestjs/common';

export const ES_PUBLICO_KEY = 'es_publico';
export const Publico = () => SetMetadata(ES_PUBLICO_KEY, true);
