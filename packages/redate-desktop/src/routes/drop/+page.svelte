<script>
    import { onMount } from "svelte";
    import BottomControls from "#lib/components/BottomControls.svelte";
    import { appState, APP_STATES, config } from "#lib/state.svelte.ts";
    import PreviewStack from "#lib/components/PreviewStack.svelte";

    let droparea = $state();
    let result = $derived(appState.latestResult);

    function summarize(result) {
        const parts = [`${result.processed} ${result.processed === 1 ? "file" : "files"} processed`];
        if (result.skippedNoDate > 0) parts.push(`${result.skippedNoDate} skipped (no date information)`);
        if (result.skippedUnchanged > 0) parts.push(`${result.skippedUnchanged} already done`);
        if (result.skippedFolders > 0) parts.push(`${result.skippedFolders} ${result.skippedFolders === 1 ? "subfolder" : "subfolders"} skipped`);
        if (result.errors.length > 0) parts.push(`${result.errors.length} failed`);
        return parts.join(", ");
    }

    $effect(() => {
        if (!droparea) return;

        const onDragOver = (e) => {
            e.preventDefault();
            e.stopPropagation();

            if (!e.dataTransfer) return;

            const hasFiles = Array.from(e.dataTransfer.items).some((item) => item.kind === "file");

            if (hasFiles) {
                droparea.classList.add("active");
            }
        };
        const onDragLeave = (e) => {
            e.preventDefault();
            e.stopPropagation();
            droparea.classList.remove("active");
        };
        const onDrop = (e) => {
            e.preventDefault();
            e.stopPropagation();
            droparea.classList.remove("active");

            if (e.dataTransfer) {
                const items = Array.from(e.dataTransfer.items);
                const fileItems = items
                    .filter((item) => item.kind === "file") // only allow files/folders
                    .map((item) => {
                        const file = item.getAsFile();
                        return file ? window.electron.showFilePath(file) : null;
                    })
                    .filter(Boolean); // remove nulls

                if (fileItems.length > 0) {
                    window.electron.setFiles(fileItems);

                    if (config.gui.confirmProcessing == false) {
                        document.startViewTransition(() => {
                            appState.status = APP_STATES.PROCESSING;
                        });
                        window.electron.startProcessing();
                    } else {
                        document.startViewTransition(() => {
                            appState.status = APP_STATES.FILES_READY;
                        });
                    }
                }
            }
        };

        droparea.addEventListener("dragover", onDragOver);
        droparea.addEventListener("dragleave", onDragLeave);
        droparea.addEventListener("drop", onDrop);

        return () => {
            if (!droparea) return;
            droparea.removeEventListener("dragover", onDragOver);
            droparea.removeEventListener("dragleave", onDragLeave);
            droparea.removeEventListener("drop", onDrop);
        };
    });

    onMount(() => {
        window.electron.onProcessingComplete((response) => {
            appState.latestResult = response.result;
            console.log(response);
            const handled = response.result.processed > 0 || response.result.skippedUnchanged > 0;

            // If some files succeeded, show the result with the errors listed
            if (response.success || handled) {
                document.startViewTransition(() => {
                    appState.status = APP_STATES.DONE;
                });
            } else {
                console.log("Processing failed:", response.result.errors);
                document.startViewTransition(() => {
                    appState.status = APP_STATES.ERROR;
                });
            }
        });

        window.electron.on("files:updated", (fileCache) => {
            // Clearing the list during a run doesn't stop the run
            if (fileCache.length === 0 && appState.status === APP_STATES.FILES_READY) {
                document.startViewTransition(() => {
                    appState.status = APP_STATES.INITIAL;
                });
            }
        });
    });
</script>

<div class="dropwindow">
    <div class="header">
        <div class="handle"></div>
    </div>

    <div class="content">
        {#if appState.status === APP_STATES.INITIAL}
            <div class="droparea" bind:this={droparea}>
                <p>Drop files or <br /> folders here</p>
            </div>
        {:else if appState.status === APP_STATES.FILES_READY}
            <PreviewStack />
        {:else if appState.status === APP_STATES.PROCESSING}
            <div>
                <span class="loader"></span>
            </div>
        {:else if appState.status === APP_STATES.DONE}
            <div class="done">
                <p class="title">
                    {#if result?.cancelled}
                        Processing cancelled
                    {:else if result?.errors.length > 0}
                        Finished with errors
                    {:else}
                        Processing complete!
                    {/if}
                </p>
                {#if result}
                    <p class="details">{summarize(result)}</p>
                    {#each result.errors as error}
                        <p class="cause">{error}</p>
                    {/each}
                {/if}
            </div>
        {:else if appState.status === APP_STATES.ERROR}
            <div class="error">
                <p class="title">Processing failed.</p>
                {#each result?.errors ?? [] as error}
                    <p class="cause">{error}</p>
                {/each}
            </div>
        {/if}
    </div>

    <BottomControls />
</div>

<style lang="scss">
    @use "#lib/styles/variables.scss" as *;
    .dropwindow {
        display: flex;
        flex-direction: column;
        box-sizing: border-box;
        height: 100%;
        color: #818181;
        font-family: "Inter", sans-serif;
        background-color: $layer-0;
        border-radius: 20px;
        border: 2px solid $layer-2;
        animation: app-load 400ms ease forwards;
        overflow: hidden;

        @keyframes app-load {
            from {
                opacity: 0;
                transform: scale(0.9);
            }
            to {
                opacity: 1;
                transform: scale(1);
            }
        }
        .header {
            -webkit-app-region: drag;
            view-transition-name: header;
            width: 100%;
            height: 25px;
            display: flex;
            align-items: center;
            justify-content: center;
            z-index: 2;

            .handle {
                width: 50px;
                height: 5px;
                background-color: $layer-3;
                border-radius: 1000px;
            }
        }

        .content {
            flex-grow: 1;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 0px 15px 0px 15px;
            min-height: 0;
            view-transition-name: content;
        }
    }

    .droparea {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 100%;
        height: 100%;
        border-radius: 10px;

        transition:
            background-color 0.2s ease,
            color 0.2s ease;

        &:global(.active) {
            background-color: $layer-2;
            color: white;
        }
        p {
            font-size: 18px;
            font-weight: 600;
            margin: 0;
            text-align: center;
            user-select: none;
        }
    }
    .details {
        margin: 0;
        font-size: 13px;
        text-align: center;
    }
    .title {
        color: white;
        text-align: center;
    }

    .loader {
        width: 60px;
        height: 60px;
        border: 5px solid $accent;
        border-bottom-color: transparent;
        border-radius: 50%;
        display: inline-block;
        box-sizing: border-box;
        animation: rotation 1s linear infinite;
    }

    @keyframes rotation {
        0% {
            transform: rotate(0deg);
        }
        100% {
            transform: rotate(360deg);
        }
    }

    .done,
    .error {
        width: 100%;
        max-height: 100%;
        display: flex;
        flex-direction: column;
        align-items: center;
        overflow-y: auto;
        overflow-x: hidden;
        gap: 5px;
        .title {
            margin: 0;
        }
        .cause {
            margin: 0;
            color: $text-secondary;
            font-size: 12px;
            text-align: center;
            white-space: normal;
            word-break: break-all;
        }
    }
</style>
