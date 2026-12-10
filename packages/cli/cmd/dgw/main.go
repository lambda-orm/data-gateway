// Command dgw is the command line of the λORM Data Gateway: its queries and its operations from a terminal, a script or
// a pipeline, by REST, WebSocket or MCP. `dgw --help`.
package main

import (
	"context"
	"os"
	"os/signal"
	"syscall"

	"github.com/lambda-orm/data-gateway/packages/cli/internal/cli"
)

func main() {
	// Ctrl-C (or a pipeline that stops) ends what is running, a subscription too, and the connection closes
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	code := cli.Run(ctx, os.Args[1:], os.Stdin, os.Stdout, os.Stderr)
	stop()
	os.Exit(code)
}
