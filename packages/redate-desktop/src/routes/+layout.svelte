<script>
    import "#lib/styles/global.scss";
    import { onNavigate } from "$app/navigation";
    import { onMount } from "svelte";
    import { config } from "#lib/state.svelte.ts";
    let { children } = $props();

    onNavigate((navigation) => {
        if (!document.startViewTransition) return;

        return new Promise((resolve) => {
            document.startViewTransition(async () => {
                resolve();
                await navigation.complete;
            });
        });
    });

    onMount(async () => {
        window.electron.on("config:updated", (updated) => Object.assign(config, updated));

        const loaded = await window.electron.getConfig();
        Object.assign(config, loaded);
        
    })
</script>

{@render children?.()}
