// The AGNTI documents area: Astro with Starlight. Static pages only.
// No analytics, no outside requests: fonts are served by the site itself.
import { defineConfig, passthroughImageService } from 'astro/config';
import starlight from '@astrojs/starlight';

export default defineConfig({
  site: 'https://docs.agnti.ai',
  image: { service: passthroughImageService() },
  integrations: [
    starlight({
      title: 'AGNTI docs',
      description: 'How to use, run and build on AGNTI: the layer you own, over AI you rent.',
      customCss: ['./src/styles/agnti.css'],
      lastUpdated: false,
      components: {
        PageTitle: './src/components/PageTitle.astro',
      },
      sidebar: [
        { label: 'Start here', items: [{ autogenerate: { directory: 'start' } }] },
        { label: 'Use AGNTI', items: [{ autogenerate: { directory: 'use' } }] },
        { label: 'Run AGNTI', items: [{ autogenerate: { directory: 'run' } }] },
        { label: 'Build on AGNTI', items: [{ autogenerate: { directory: 'build' } }] },
        { label: 'Reference', items: [{ autogenerate: { directory: 'reference' } }] },
      ],
    }),
  ],
});
