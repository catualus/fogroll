<script lang="ts">
  /** What's new, a line for each change. */
  let { changes }: { changes: string[] } = $props();
</script>

<!-- No keys: an update's list comes from outside, and could have the same line twice. -->
<ul class="list-disc space-y-1 pl-5 leading-snug marker:text-quiet">
  {#each changes as change}
    <li>{change}</li>
  {/each}
</ul>
