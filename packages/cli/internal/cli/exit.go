package cli

import (
	"errors"
	"fmt"
	"io"
	"strings"

	gateway "github.com/lambda-orm/data-gateway/packages/client-go"
)

// The exit codes of dgw, for scripts and pipelines
const (
	// ExitOK: the command did what it was asked
	ExitOK = 0
	// ExitFailed: the gateway answered an error (the query, a permission, a name that doesn't exist…), or what was
	// checked is false (stage exists, an approval rejected)
	ExitFailed = 1
	// ExitUsage: the command, its flags, its data or the configuration are wrong
	ExitUsage = 2
	// ExitConnection: the gateway can't be reached (refused, closed, a handshake rejected)
	ExitConnection = 3
)

// usageError is a mistake of who calls: a flag, an argument, data that is not JSON
type usageError struct{ message string }

func (e *usageError) Error() string { return e.message }

func usageErrorf(format string, a ...any) error { return &usageError{fmt.Sprintf(format, a...)} }

// failedError is a check that came out false: the exit code 1 without a gateway error
type failedError struct{ message string }

func (e *failedError) Error() string { return e.message }

// ExitCode is the exit code of what a command returned
func ExitCode(err error) int {
	if err == nil {
		return ExitOK
	}
	var usage *usageError
	if errors.As(err, &usage) {
		return ExitUsage
	}
	var gw *gateway.Error
	if errors.As(err, &gw) {
		if gw.Code == gateway.CodeTransport {
			return ExitConnection
		}
		return ExitFailed
	}
	var failed *failedError
	if errors.As(err, &failed) {
		return ExitFailed
	}
	// the errors of cobra (an unknown command or flag, the number of arguments) and of a connection string
	return ExitUsage
}

// PrintError writes what went wrong to stderr: the code of the gateway first, so a script can grep it
func PrintError(w io.Writer, err error) {
	var gw *gateway.Error
	if errors.As(err, &gw) {
		detail := []string{}
		if gw.Name != "" {
			detail = append(detail, gw.Name)
		}
		if gw.Status != 0 {
			detail = append(detail, fmt.Sprint(gw.Status))
		}
		if gw.DBCode != "" {
			detail = append(detail, "db "+gw.DBCode)
		}
		text := "dgw: " + string(gw.Code)
		if len(detail) > 0 {
			text += " (" + strings.Join(detail, ", ") + ")"
		}
		fmt.Fprintf(w, "%s: %s\n", text, gw.Message)
		for _, s := range gw.Suggestions {
			fmt.Fprintf(w, "  %s doesn't exist; did you mean %s?\n", s.Name, strings.Join(s.DidYouMean, ", "))
		}
		return
	}
	var failed *failedError
	if errors.As(err, &failed) {
		if failed.message != "" {
			fmt.Fprintln(w, "dgw: "+failed.message)
		}
		return
	}
	fmt.Fprintln(w, "dgw: "+err.Error())
}
