<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { destroy, init } from 'ai-site-pilot/widget';

  let { children } = $props();

  onMount(() => {
    init({
      apiEndpoint: '/api/chat',
      onNavigate: (href) => void goto(href),
      suggestions: ['Show me the plans', 'How do I reach you?'],
    });
    return destroy;
  });
</script>

{@render children()}
