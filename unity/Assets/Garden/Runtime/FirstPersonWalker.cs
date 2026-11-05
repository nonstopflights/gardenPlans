using UnityEngine;
#if ENABLE_INPUT_SYSTEM
using UnityEngine.InputSystem;
#endif

namespace Garden
{
    /// <summary>
    /// Walk the garden at eye height: WASD or arrows to move, mouse to look, Shift to hurry.
    /// Click to capture the mouse, Esc to release it.
    /// </summary>
    [RequireComponent(typeof(CharacterController))]
    public class FirstPersonWalker : MonoBehaviour
    {
        public Transform eyes;
        public float walkSpeed = 1.4f;
        public float runSpeed = 3.2f;
        [Tooltip("Degrees per pixel of mouse movement.")]
        public float lookSensitivity = 0.12f;
        public float gravity = -9.81f;
        [Tooltip("Below this height you are put back at the start.")]
        public float fallLimit = -30f;

        CharacterController body;
        Vector3 start; Quaternion startRot;
        float pitch, fallSpeed;

        void Awake()
        {
            body = GetComponent<CharacterController>();
            if (eyes == null) { var cam = GetComponentInChildren<Camera>(); if (cam) eyes = cam.transform; }
            start = transform.position; startRot = transform.rotation;
        }

        void OnEnable() => SetCursorCaptured(true);
        void OnDisable() => SetCursorCaptured(false);

        static void SetCursorCaptured(bool on)
        {
            Cursor.lockState = on ? CursorLockMode.Locked : CursorLockMode.None;
            Cursor.visible = !on;
        }

        void Update()
        {
            Vector2 move = Vector2.zero, look = Vector2.zero; bool run = false, release = false, capture = false;
#if ENABLE_INPUT_SYSTEM
            var k = Keyboard.current; var m = Mouse.current;
            if (k != null)
            {
                if (k.wKey.isPressed || k.upArrowKey.isPressed) move.y += 1;
                if (k.sKey.isPressed || k.downArrowKey.isPressed) move.y -= 1;
                if (k.dKey.isPressed || k.rightArrowKey.isPressed) move.x += 1;
                if (k.aKey.isPressed || k.leftArrowKey.isPressed) move.x -= 1;
                run = k.leftShiftKey.isPressed || k.rightShiftKey.isPressed;
                release = k.escapeKey.wasPressedThisFrame;
            }
            if (m != null) { look = m.delta.ReadValue(); capture = m.leftButton.wasPressedThisFrame; }
#else
            move = new Vector2(Input.GetAxisRaw("Horizontal"), Input.GetAxisRaw("Vertical"));
            look = new Vector2(Input.GetAxisRaw("Mouse X"), Input.GetAxisRaw("Mouse Y")) * 10f;
            run = Input.GetKey(KeyCode.LeftShift) || Input.GetKey(KeyCode.RightShift);
            release = Input.GetKeyDown(KeyCode.Escape);
            capture = Input.GetMouseButtonDown(0);
#endif
            if (release) SetCursorCaptured(false);
            else if (capture && Cursor.lockState != CursorLockMode.Locked) SetCursorCaptured(true);

            if (Cursor.lockState == CursorLockMode.Locked)
            {
                transform.Rotate(0f, look.x * lookSensitivity, 0f, Space.World);
                pitch = Mathf.Clamp(pitch - look.y * lookSensitivity, -85f, 85f);
                if (eyes) eyes.localRotation = Quaternion.Euler(pitch, 0f, 0f);
            }

            Vector3 dir = transform.right * move.x + transform.forward * move.y;
            if (dir.sqrMagnitude > 1f) dir.Normalize();
            if (body.isGrounded && fallSpeed < 0f) fallSpeed = -1f;
            fallSpeed += gravity * Time.deltaTime;
            body.Move((dir * (run ? runSpeed : walkSpeed) + Vector3.up * fallSpeed) * Time.deltaTime);

            if (transform.position.y < fallLimit)
            {
                body.enabled = false; transform.SetPositionAndRotation(start, startRot); body.enabled = true; fallSpeed = 0f;
            }
        }
    }
}
