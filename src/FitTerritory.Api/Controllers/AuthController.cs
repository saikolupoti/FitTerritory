using FitTerritory.Application.Dtos.Auth;
using FitTerritory.Application.Interfaces;
using FitTerritory.Api.Extensions;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace FitTerritory.Api.Controllers;

[ApiController]
[Route("api/auth")]
public class AuthController : ControllerBase
{
    private readonly IAuthService _auth;

    private readonly IAccountService _account;

    public AuthController(IAuthService auth, IAccountService account)
    {
        _auth = auth;
        _account = account;
    }

    [HttpPost("register")]
    [EnableRateLimiting(RateLimits.Auth)]
    public async Task<IActionResult> Register(RegisterRequest request)
        => Ok(await _auth.RegisterAsync(request));

    [HttpPost("login")]
    [EnableRateLimiting(RateLimits.Auth)]
    public async Task<IActionResult> Login(LoginRequest request)
        => Ok(await _auth.LoginAsync(request));

    [HttpGet("options")]
    public IActionResult Options() => Ok(new { passwordReset = _account.CanResetPassword });

    [HttpPost("forgot")]
    [EnableRateLimiting(RateLimits.Auth)]
    public async Task<IActionResult> Forgot(ForgotRequest request)
    {
        await _account.SendCodeAsync(request.Email);
        return NoContent();
    }

    [HttpPost("forgot/check")]
    [EnableRateLimiting(RateLimits.Auth)]
    public async Task<IActionResult> CheckCode(CodeRequest request)
    {
        await _account.CheckCodeAsync(request.Email, request.Code);
        return NoContent();
    }

    [HttpPost("forgot/reset")]
    [EnableRateLimiting(RateLimits.Auth)]
    public async Task<IActionResult> Reset(ResetRequest request) => Ok(await _account.ResetPasswordAsync(request));

    [Authorize]
    [HttpGet("contents")]
    public async Task<IActionResult> Contents() => Ok(await _account.GetContentsAsync(User.GetUserId()));

    [Authorize]
    [HttpPost("password")]
    [EnableRateLimiting(RateLimits.Auth)]
    public async Task<IActionResult> ChangePassword(ChangePasswordRequest request)
        => Ok(await _account.ChangePasswordAsync(User.GetUserId(), request.Current, request.Password, request.Endpoint));

    [Authorize]
    [HttpPost("delete")]
    [EnableRateLimiting(RateLimits.Auth)]
    public async Task<IActionResult> Delete(DeleteAccountRequest request)
    {
        await _account.DeleteAsync(User.GetUserId(), request.Password);
        return NoContent();
    }

    [Authorize]
    [HttpGet("me")]
    public async Task<IActionResult> Me([FromQuery] int utcOffsetMinutes = 0)
        => Ok(await _auth.GetProfileAsync(User.GetUserId(), utcOffsetMinutes));

    [Authorize]
    [HttpPut("profile")]
    public async Task<IActionResult> UpdateProfile(UpdateProfileRequest request)
        => Ok(await _auth.UpdateProfileAsync(User.GetUserId(), request));

    [Authorize]
    [HttpPut("device-token")]
    public async Task<IActionResult> DeviceToken(DeviceTokenRequest request)
    {
        await _auth.UpdateDeviceTokenAsync(User.GetUserId(), request.DeviceToken);
        return NoContent();
    }
}
