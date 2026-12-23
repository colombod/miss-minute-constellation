// Server-to-server dispatch only. The badge has neither a Tailscale identity
// nor a way to select the destination or submit a raw message here.
package handler

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"os"
	"slices"
	"time"

	"tailscale.com/ipn/store/mem"
	"tailscale.com/tsnet"
)

type envelope struct {
	Kind    string `json:"kind"`
	ID      string `json:"id"`
	Message string `json:"message"`
	At      int64  `json:"at"`
}

func verify(body []byte, signature, key string, now int64) bool {
	sig, err := hex.DecodeString(signature)
	if key == "" || err != nil || len(body) > 2048 {
		return false
	}
	mac := hmac.New(sha256.New, []byte(key))
	mac.Write([]byte("miss-minute/wrath/v1\n"))
	mac.Write(body)
	if !hmac.Equal(sig, mac.Sum(nil)) {
		return false
	}
	var e envelope
	return json.Unmarshal(body, &e) == nil && len(e.ID) == 36 && e.At >= now-60 && e.At <= now+5 && len(e.Message) > 0 && len(e.Message) <= 880
}

func Handler(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	body, err := io.ReadAll(io.LimitReader(r.Body, 2049))
	if r.Method != "POST" || err != nil || !verify(body, r.Header.Get("X-Minute-Signature"), os.Getenv("BLOB_READ_WRITE_TOKEN"), time.Now().Unix()) {
		w.WriteHeader(401)
		return
	}
	key := os.Getenv("TS_AUTHKEY")
	if key == "" {
		w.WriteHeader(503)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()
	dir, err := os.MkdirTemp("", "minute-")
	if err != nil {
		w.WriteHeader(503)
		return
	}
	defer os.RemoveAll(dir)
	quiet := func(string, ...any) {}
	node := &tsnet.Server{Dir: dir, Hostname: "miss-minute-vercel", AdvertiseTags: []string{"tag:miss-minute"}, Store: new(mem.Store), AuthKey: key, Ephemeral: true, Logf: quiet, UserLogf: quiet}
	defer node.Close()
	status, err := node.Up(ctx)
	if err != nil {
		log.Print("bridge: registration failed")
		w.WriteHeader(503)
		return
	}
	if status.Self == nil || status.Self.Tags == nil || !slices.Contains(status.Self.Tags.AsSlice(), "tag:miss-minute") {
		log.Print("bridge: missing tag on registered node")
		w.WriteHeader(503)
		return
	}
	// Pin the actual registered peer and dial only its Tailscale address.
	dest := ""
	for _, peer := range status.Peer {
		fingerprint := sha256.Sum256([]byte(peer.ID))
		if peer.HostName != "amplifier-srv-01" || hex.EncodeToString(fingerprint[:]) != "c8d856b85ea79bb59e357d6bea92bdafeff74469ba6466ad9435e23991db2020" {
			continue
		}
		for _, ip := range peer.TailscaleIPs {
			if ip.Is4() {
				if dest != "" {
					w.WriteHeader(503)
					return
				}
				dest = ip.String() + ":18443"
			}
		}
	}
	if dest == "" {
		log.Print("bridge: peer unavailable")
		w.WriteHeader(503)
		return
	}
	conn, err := node.Dial(ctx, "tcp", dest)
	if err != nil {
		log.Print("bridge: dial failed")
		w.WriteHeader(503)
		return
	}
	defer conn.Close()
	deadline, _ := ctx.Deadline()
	conn.SetDeadline(deadline)
	var task envelope
	if json.Unmarshal(body, &task) != nil {
		w.WriteHeader(400)
		return
	}
	if task.Kind == "memory" {
		sig := r.Header.Get("X-Minute-Memory")
		if _, err := hex.DecodeString(sig); len(sig) != 64 || err != nil {
			w.WriteHeader(401)
			return
		}
		frame := append([]byte("Cmemory "+sig+" "), body...)
		if len(frame) > 2048 {
			w.WriteHeader(400)
			return
		}
		if _, err = conn.Write(append(frame, '\n')); err != nil {
			w.WriteHeader(502)
			return
		}
		reply, readErr := io.ReadAll(io.LimitReader(conn, 2049))
		if readErr != nil || len(reply) > 2048 || !json.Valid(reply) {
			w.WriteHeader(502)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write(reply)
		return
	}
	if _, err = conn.Write(append(append([]byte{'C'}, body...), '\n')); err != nil {
		w.WriteHeader(502)
		return
	}
	var ack [2]byte
	if _, err = io.ReadFull(conn, ack[:]); err != nil || string(ack[:]) != "OK" {
		log.Print("bridge: no acknowledgment")
		w.WriteHeader(502)
		return
	}
	w.WriteHeader(204)
}
